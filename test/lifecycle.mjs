import assert from 'node:assert/strict'
export async function lifecycle({ workspace, create, rpc, ask, model, snapshot, until, requests, page }) {
  const main = await create(await workspace('归档助理'), 'gw-assistant')
  const workspaceId = await workspace('归档验证')
  const target = await create(workspaceId, 'standard')
  const settings = {
    main,
    mode: 'unrestricted',
    sources: [],
    workspaces: [{ id: workspaceId, read: true, deliver: true }],
  }
  const save = async (settings) =>
    rpc('gwAssistant/save', { revision: (await snapshot()).revision, settings })
  await save(settings)
  await ask(target, '明早八点半前提交 NAS 备份计划')
  await until(() => requests.find((r) => JSON.stringify(r.messages).includes('NAS 备份')), '目标会话')
  const state = async (sessionId) => rpc('session/state', { sessionId })
  const idle = async (sessionId) => until(async () => !(await state(sessionId)).running, '等待原生空闲')
  await idle(target)
  const visible = async () => (await snapshot()).sessions.some((s) => s.id === target)
  for (const [action, marker] of [
    ['archive', '归档验证工作区的普通会话'],
    ['restore', '取消归档验证工作区的普通会话'],
  ]) {
    const tool = 'assistant_sessions'
    model.commands.unshift({
      marker,
      tool,
      args: { action: 'list', workspaceId },
      then: { tool, args: { workspaceId, action, sessionIds: target } },
    })
    await ask(main, marker)
    await until(async () => (await visible()) === (action === 'restore'), action)
    await idle(main)
  }
  assert.equal(
    requests.filter(
      (r) =>
        r.tools?.some((t) => t.name === 'bash') &&
        !r.tools?.some((t) => t.name === 'assistant_draft') &&
        JSON.stringify(r.messages).includes('NAS 备份'),
    ).length,
    1,
  )
  console.log('PASS 助理调用原生会话归档和恢复，恢复后未唤醒执行会话')

  await idle(main)
  const residual = await create(workspaceId, 'standard')
  let release
  model.hold = new Promise((resolve) => {
    release = resolve
  })
  try {
    await ask(residual, '整理日报布局，模拟中断')
    await until(async () => (await state(residual)).running, '等待目标运行')
    await ask(residual, '过期测试指令')
    await ask(residual, '保留测试指令')
    await until(async () => (await state(residual)).queue?.length === 2, '两条排队指令')
    await rpc('session/cancel', { sessionId: residual })
    await idle(residual)
  } finally {
    release()
    model.hold = undefined
  }
  const [old, keep] = (await state(residual)).queue
  const checkQueue = async (marker, action, itemIds) => {
    const tool = 'assistant_sessions'
    model.commands.unshift({
      marker,
      tool,
      args: { action: 'list', workspaceId },
      then: { tool, args: { workspaceId, action, sessionIds: residual, ...(itemIds ? { itemIds } : {}) } },
    })
    const start = requests.length
    await ask(main, marker)
    await until(
      () => requests.slice(start).filter((r) => r.tools?.some((t) => t.name === tool)).length >= 3,
      marker,
    )
    await idle(main)
  }
  await checkQueue('请归档中断会话', 'archive')
  assert((await snapshot()).sessions.some((s) => s.id === residual))
  assert.equal((await state(residual)).queue.length, 2)
  await checkQueue('请清掉刚才的过期测试指令', 'remove', old.id)
  assert.deepEqual(
    (await state(residual)).queue.map((q) => q.id),
    [keep.id],
  )
  assert(!(await state(residual)).running)
  console.log('PASS 中断会话实际残留两条指令，归档跳过，明确清理只移除指定原件')
  await page.goto(new URL('/?patrol#gw-assistant-home', page.url()).href)
  await page.locator('.gw-nav').getByText('设置').click()
  const toggle = page.getByLabel('启用主动巡查')
  assert(!(await toggle.isChecked()))
  await toggle.check()
  await page.getByLabel('临期提前小时数').fill('36')
  await page.getByRole('button', { name: '保存设置' }).click()
  await until(async () => (await snapshot()).settings.patrol?.dueHours === 36, '保存巡查参数')
  await page.locator('.gw-nav').getByText('首页').click()
  await page.getByRole('button', { name: '全量巡查' }).click()
  const section = page.locator('.gw-home .gw-patrol')
  await section.getByText('请核对 NAS 备份安排').waitFor()
  const grouped = requests.filter((r) => JSON.stringify(r.system ?? '').includes('评估私人助理巡查候选'))
  assert(grouped.length >= 1)
  assert(grouped.every((r) => !r.tools?.length))
  await ask(main, '巡查有什么提醒')
  await until(
    () =>
      requests.some(
        (r) =>
          JSON.stringify(r.messages.at(-1)).includes('近期巡查提醒') &&
          JSON.stringify(r.messages.at(-1)).includes('请核对 NAS 备份安排'),
      ),
    '主会话按需查询提醒',
  )
  await idle(main)
  await page.setViewportSize({ width: 360, height: 790 })
  assert(await section.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  const before = page.url()
  const count = requests.length
  await section.getByText('查看依据').click()
  await section.getByText('明早八点半前提交 NAS 备份计划', { exact: true }).waitFor()
  await section.getByText(/截止 .*08:30/).waitFor()
  assert.equal(page.url(), before)
  assert.equal(requests.length, count)
  assert(await section.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  console.log('PASS 360 像素查看巡查原话和中文截止时刻，未跳转或追加模型请求')
  await section.getByText('明天提醒').click()
  await until(async () => !(await snapshot()).patrol.items.length, '延后提醒')
  console.log('PASS 网页启用巡查、手动单批无工具评估、360 像素布局、延后提醒同步')
}
