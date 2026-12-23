import assert from 'node:assert/strict'

export async function automation({
  workspace,
  create,
  snapshot,
  rpc,
  model,
  ask,
  until,
  page,
  restart,
  requests,
}) {
  const folder = await workspace('每日学习')
  const main = await create(folder, 'gw-assistant')
  const target = await create(folder, 'standard')
  const settings = {
    reportMode: 'card',
    main,
    mode: 'unrestricted',
    sources: [],
    workspaces: [{ id: folder, read: true, deliver: true }],
  }
  await rpc('gwAssistant/save', { revision: (await snapshot()).revision, settings })
  const catalog = () => rpc('schedule/catalog')
  const plan = {
    action: 'create',
    workspaceId: folder,
    sessionId: target,
    title: '认知拓展',
    body: '先查过往目录，写一篇学习文章并附上三道题。',
    when: '每天早上8点',
  }
  async function command(marker, args) {
    model.commands.push({ marker, tool: 'assistant_schedule', args })
    const from = requests.length
    await ask(main, marker)
    await until(
      () => requests.slice(from).some((r) => JSON.stringify(r.messages.at(-1)).includes(marker)),
      '调度请求进入 Main',
    )
    await until(async () => !(await rpc('session/state', { sessionId: main })).running, '调度操作结束')
  }
  await command('在每日学习设定时任务，每天早上8点：' + plan.body, plan)
  const entries = (await catalog()).filter((e) => e.title === plan.title)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].target.sessionId, target)
  assert.equal(entries[0].prompt, plan.body)
  assert.equal(entries[0].kind, 'daily')
  assert.equal(entries[0].lastDelivery, undefined)
  console.log('PASS Main 创建原生每日计划，未立即执行')

  await command('请在每日学习再设定时任务，每天早上八点：' + plan.body, { ...plan, when: '每天早上八点' })
  assert.equal((await catalog()).filter((e) => e.title === plan.title).length, 1)
  console.log('PASS 相同时刻和正文再次登记，原生计划仍只有一份')
  const scheduleId = entries[0].id
  const get = async () => (await catalog()).find((e) => e.id === scheduleId)
  await command('暂停认知拓展', { action: 'pause', scheduleId })
  assert.equal((await get()).status, 'paused')
  await command('把认知拓展改为每周一 09:30', { action: 'update', scheduleId, when: '每周一 09:30' })
  assert.deepEqual((await get()).weekdays, [1])
  await command('恢复认知拓展', { action: 'resume', scheduleId })
  assert.equal((await get()).status, 'active')
  console.log('PASS 修改计划，暂停并恢复')
  await command('在每日学习新建专用会话设定时任务，3秒后：专用会话启动测试', {
    ...plan,
    sessionId: '',
    title: '首次新建测试',
    body: '专用会话启动测试',
    when: '3秒后',
  })
  const dedicated = await until(
    async () => (await catalog()).find((e) => e.title === '首次新建测试'),
    '登记新会话计划',
  )
  assert.equal(dedicated.target.kind, 'new_once')
  const delivered = await until(
    async () => (await snapshot()).tasks.find((t) => t.title === '定时 · 首次新建测试' && t.receipt),
    '首次执行创建普通会话并回执',
  )
  assert.equal(delivered.sessionId, dedicated.target.sessionId)
  assert.notEqual(delivered.sessionId, target)
  assert.equal(delivered.workspaceId, folder)
  console.log('PASS 到时首次创建独立普通会话，投递和回执绑定到同一会话')
  const token = '定时短测仅回复收到'
  await command('在每日学习设定时任务，结果回主会话，5秒后：' + token, {
    ...plan,
    feedback: 'main',
    title: '定时短测',
    body: token,
    when: '5秒后',
  })
  const short = (await catalog()).find((e) => e.title === '定时短测')
  assert(short && !short.lastDelivery)
  const before = requests.length
  await page.close()
  await until(
    () =>
      requests
        .slice(before)
        .some(
          (r) =>
            !r.tools?.some((t) => t.name === 'assistant_draft') &&
            JSON.stringify(r.messages.at(-1)).includes(token),
        ),
    '关闭网页后原生调度器投递',
  )
  console.log('PASS 浏览器已关闭，DSH 独立唤醒固定会话')
  page = await restart()
  assert.equal((await get()).status, 'active')
  const task = await until(
    async () => (await snapshot()).tasks.find((t) => t.title === '定时 · 定时短测' && t.receipt),
    '重启核对定时回执',
  )
  assert.equal(task.sessionId, target)
  assert.equal(task.callerId, main)
  await until(async () => {
    const { cursor } = await rpc('session/state', { sessionId: main })
    const { records } = await rpc('session/events', {
      address: { kind: 'session', sessionId: main },
      throughSeq: cursor,
    })
    return (
      records.filter((r) => r.event.type === 'plugin:gw-assistant/result' && r.event.data.taskId === task.id)
        .length === 1
    )
  }, 'Main 获得定时回执')
  console.log('PASS 重启后保留原生计划，结果确实回到 Main')
  await page.getByText('私人助理', { exact: true }).first().click()
  await page.locator('.gw-schedules').getByText('认知拓展', { exact: true }).waitFor()
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  await page.locator('.gw-schedules').getByText('认知拓展', { exact: true }).waitFor()
  await command('删除认知拓展', { action: 'delete', scheduleId })
  assert.equal(await get(), undefined)
  console.log('PASS 首页、任务页显示原生计划，Main 删除成功')

  const timed = await create(folder, 'standard')
  const hold = Promise.withResolvers()
  model.hold = hold.promise
  try {
    await command('在每日学习设定时任务，3秒后：检查文件同步状态', {
      ...plan,
      sessionId: timed,
      title: '运行中补充',
      when: '3秒后',
      body: '检查文件同步状态',
    })
    await until(
      async () => (await snapshot()).tasks.some((t) => t.sessionId === timed && t.status === 'running'),
      '定时轮次开始',
    )
    const { cursor } = await rpc('session/state', { sessionId: timed })
    const { records } = await rpc('session/events', {
      address: { kind: 'session', sessionId: timed },
      throughSeq: cursor,
    })
    const inputs = records
      .map(({ event }) => event)
      .filter((e) => e.type === 'user/message' && e.data.source.kind === 'schedule')
    assert.equal(inputs.length, 2)
    assert.match(inputs[0].data.content[0].text, /^\[SCHEDULE CHANGE\]/)
    await ask(main, '补充要求：只核对目录')
    await until(
      async () => (await rpc('session/state', { sessionId: timed })).queue.length === 1,
      '原轮次收到补充',
    )
    assert.equal((await snapshot()).tasks.filter((t) => t.sessionId === timed).length, 1)
    console.log('PASS 同轮含计划变更通知和实际投递，补充只进入原定时轮次一次')
  } finally {
    hold.resolve()
    model.hold = undefined
  }
}
