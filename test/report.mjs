import assert from 'node:assert/strict'
export async function report({
  workspace,
  create,
  ask,
  rpc,
  snapshot,
  model,
  requests,
  until,
  page,
  restart,
}) {
  const main = await create(await workspace('主动汇报测试'), 'gw-assistant')
  const project = await workspace('对照项目')
  const target = await create(project, 'standard')
  const settings = {
    main,
    mode: 'unrestricted',
    reportDelay: 0,
    sources: [],
    workspaces: [{ id: project, read: true, deliver: true }],
  }
  await rpc('gwAssistant/save', { settings, revision: (await snapshot()).revision })
  const marker = '交办文件比对实验'
  model.commands.unshift({
    marker,
    tool: 'assistant_draft',
    args: {
      kind: 'task',
      workspaceId: project,
      sessionId: target,
      body: '检查文件同步状态',
      brief: '核实两份文件',
    },
  })
  const hold = Promise.withResolvers()
  const answer = Promise.withResolvers()
  model.reportHold = hold.promise
  await ask(main, marker)
  const trace = async () => {
    const { cursor } = await rpc('session/state', { sessionId: main })
    const { records } = await rpc('session/events', {
      address: { kind: 'session', sessionId: main },
      throughSeq: cursor,
    })
    return records.map((r) => r.event)
  }
  const incoming = (e) => e.type === 'user/message' && e.data.source.kind === 'agent-message'
  try {
    await until(
      async () => (await snapshot()).tasks.find((t) => t.callerId === main && t.answered),
      '执行会话已答复',
    )
    await page.waitForTimeout(900)
    assert((await rpc('session/state', { sessionId: main })).running)
    assert.equal((await trace()).filter(incoming).length, 0)
    await page.goto(new URL('/?pending#gw-assistant-home', page.url()).href)
    await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
    await page
      .locator('.gw-task')
      .getByText('等待回传给助理', { exact: true })
      .first()
      .waitFor({ timeout: 6000 })
    model.answerHold = answer.promise
  } finally {
    hold.resolve()
    model.reportHold = undefined
  }
  console.log('PASS Main 忙碌中执行方已经完成，汇报等到 Main 空闲')
  try {
    await until(async () => (await trace()).some(incoming), 'Main 原生收件')
    const card = page.locator('.gw-task').filter({ hasText: '回传中，等待助理答复' })
    await card.first().waitFor({ timeout: 8000 })
    await card.first().locator('.gw-cardtext').click()
    await card.first().locator('.gw-body').filter({ hasText: '两份文件需要确认' }).waitFor({ timeout: 4000 })
    console.log('PASS 等待回传和等待答复分别显示，模型还未答复时可从任务卡查看执行方原文')
  } finally {
    answer.resolve()
    model.answerHold = undefined
  }
  await until(
    async () =>
      (await trace()).some(
        (e) =>
          e.type === 'assistant/message' &&
          JSON.stringify(e.data.message).includes('比对结果已返回，请核对两份文件'),
      ),
    'Main 主动回复',
  )
  const reportCall = requests.find(
    (r) =>
      r.tools?.some((t) => t.name === 'assistant_tasks') &&
      !r.tools.some((t) => t.name === 'assistant_draft') &&
      JSON.stringify(r.messages).includes('两份文件需要确认'),
  )
  assert.match(JSON.stringify(reportCall.messages), /本轮自动汇报/)
  assert.deepEqual(reportCall.tools.map((t) => t.name).sort(), [
    'assistant_directory',
    'assistant_project_overview',
    'assistant_read',
    'assistant_search',
    'assistant_session_read',
    'assistant_session_search',
    'assistant_session_status',
    'assistant_tasks',
  ])
  console.log('PASS 自动汇报轮仅向模型声明 8 个只读查询工具，不再诱导文件和终端调用')
  const next = requests.length
  await ask(main, '查看助理原有工具是否恢复')
  const resumed = await until(
    () =>
      requests
        .slice(next)
        .find((r) => r.tools && JSON.stringify(r.messages).includes('查看助理原有工具是否恢复')),
    '普通工具恢复',
  )
  assert(
    resumed.tools.some((t) => t.name === 'bash') && resumed.tools.some((t) => t.name === 'assistant_goal'),
  )
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '普通轮结束')
  assert.equal((await trace()).filter(incoming).length, 1)
  console.log('PASS 原生收件仅一次，未追加用户消息也能主动回答')

  await until(
    async () => (await snapshot()).tasks.find((t) => t.callerId === main && t.reportStatus === 'spoken'),
    '关联主动答复',
  )
  const show = async () => {
    await page.goto(new URL('/?feedback#gw-assistant', page.url()).href)
    await page.locator('.gw-source:visible').filter({ hasText: '来自 对照项目' }).waitFor()
    assert.equal(await page.locator('.gw-result:visible,.gw-receipt .gw-strip:visible').count(), 0)
    await page.getByText('比对结果已返回，请核对两份文件。', { exact: true }).first().waitFor()
  }
  await show()
  for (const width of [1440, 360, 412]) {
    await page.setViewportSize({ width, height: 820 })
    await page.waitForTimeout(300)
    assert(
      await page
        .locator('.gw-source:visible')
        .evaluate(
          (n) => n.scrollWidth <= n.clientWidth + 1 && n.getBoundingClientRect().right <= innerWidth + 1,
        ),
    )
    if (width !== 412) await page.screenshot({ path: 'artifacts/active-' + width + '.png' })
  }
  const count = requests.length
  page = await restart()
  await show()
  assert.equal(requests.length, count)
  assert.equal((await trace()).filter(incoming).length, 1)
  console.log('PASS 轻量来源在桌面与手机无溢出，重启不重发，不出现重复卡片和未读条')
  const n = requests.length
  await ask(main, '刚才的依据呢')
  await until(
    () =>
      requests
        .slice(n)
        .some(
          (r) =>
            JSON.stringify(r.messages).includes('比对结果已返回，请核对两份文件') &&
            JSON.stringify(r.messages).includes('刚才的依据呢'),
        ),
    '承接主动回复',
  )
  assert.equal((await snapshot()).tasks.filter((t) => t.callerId === main).length, 1)
  console.log('PASS 用户可以在同一 Main 继续问依据，模型记得刚才的答复，没有新增交办')
  await page.evaluate(() => (location.hash = 'gw-assistant-home'))
  await page.locator('.gw-nav').getByText('设置').click()
  const mode = page.getByLabel('任务反馈方式')
  assert.equal(await mode.inputValue(), 'active')
  const parallel = page.getByLabel('允许同一工作区的不同会话并行执行')
  assert.equal(await parallel.isChecked(), false)
  await parallel.check()
  await mode.selectOption('card')
  await page.getByText('卡片附带 AI 总结').waitFor()
  await mode.selectOption('board')
  await page.getByText('仅在任务看板查看结果。').waitFor()
  await mode.selectOption('active')
  await page.getByLabel('合并等待时间').selectOption('15')
  await page.getByText('保存设置', { exact: true }).click()
  await until(async () => (await snapshot()).settings.reportDelay === 15, '合并时间保存')
  assert.equal((await snapshot()).settings.parallelSessions, true)
  console.log('PASS 三种反馈设置可切换，默认主动汇报，同工作区并行需显式开启')
}
