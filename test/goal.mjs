import assert from 'node:assert/strict'
export async function goal({ workspace, create, rpc, ask, model, snapshot, until, requests }) {
  const main = await create(await workspace('目标助理'), 'gw-assistant')
  const project = await workspace('持续推进示例')
  let sessionId = await create(project, 'standard')
  const settings = {
    main,
    mode: 'unrestricted',
    reportMode: 'board',
    sources: [],
    workspaces: [{ id: project, read: true, deliver: true }],
  }
  await rpc('gwAssistant/save', { settings, revision: (await snapshot()).revision })
  const run = async (marker, action, objective) => {
    const tool = 'assistant_goal'
    model.commands.unshift({
      marker,
      tool,
      args: { sessionId, action: 'get' },
      then: { tool, args: { sessionId, action, objective } },
    })
    const n = requests.length
    await ask(main, marker)
    await until(
      () => requests.slice(n).some((r) => JSON.stringify(r.messages.at(-1)).includes('executed')),
      '目标回执 ' + action,
    )
    await until(async () => !(await rpc('session/state', { sessionId: main })).running, '助理空闲')
  }
  const hold = Promise.withResolvers()
  model.hold = hold.promise
  try {
    await run('【预算 10分钟 4轮】创建目标：整理日报布局', 'create', '整理日报布局')
    await until(async () => (await rpc('session/state', { sessionId })).running, '原生 Goal 续行')
    await until(
      async () => (await snapshot()).tasks.some((t) => t.sessionId === sessionId && t.status === 'running'),
      '看板跟踪目标',
    )
    const tracked = (await snapshot()).tasks.find((t) => t.sessionId === sessionId)
    assert.match(tracked.detail, /原生轮次 1\/4/)
    assert(Math.abs(tracked.goal.deadline - Date.now() - 600000) < 30000)
    await run('暂停这个目标', 'pause')
    await until(async () => !(await rpc('session/state', { sessionId })).running, '中断原生目标')
    await run('修改目标为整理日报布局并核实', 'edit', '整理日报布局并核实')
    assert(!(await rpc('session/state', { sessionId })).running)
    await run('恢复这个目标', 'resume')
    await until(async () => (await rpc('session/state', { sessionId })).running, '目标恢复')
    await run('请暂停这个目标', 'pause')
    await until(async () => !(await rpc('session/state', { sessionId })).running, '目标已暂停')
    const { cursor } = await rpc('session/state', { sessionId })
    const { records } = await rpc('session/events', {
      address: { kind: 'session', sessionId },
      throughSeq: cursor,
    })
    const sources = records.filter((r) => r.event.type === 'user/message').map((r) => r.event.data.source)
    assert.equal(sources.filter((s) => s.kind === 'goal' && s.round > 0).length, 2)
    assert(!sources.some((s) => s.kind === 'agent-message'))
    console.log('PASS DSH 真实 Goal 创建、暂停、编辑、恢复与任务看板联动，无重复交办')
  } finally {
    hold.resolve()
    model.hold = undefined
  }

  sessionId = await create(project, 'standard')
  const stall = Promise.withResolvers()
  model.stalledRounds = 0
  model.stallHold = stall.promise
  try {
    await run('【预算 10分钟 8轮】创建目标：等待校样补齐', 'create', '等待校样补齐')
    const stopped = await until(
      async () => (await snapshot()).tasks.find((t) => t.sessionId === sessionId && t.ended),
      '连续三轮无进展，自动暂停',
    )
    assert.equal(stopped.status, 'review')
    assert.match(stopped.detail, /连续 3 轮.*已暂停/)
    assert(model.stalledRounds >= 3 && model.stalledRounds <= 4)
    await until(async () => !(await rpc('session/state', { sessionId })).running, '无进展暂停后空闲')
    const { cursor } = await rpc('session/state', { sessionId })
    const { records } = await rpc('session/events', {
      address: { kind: 'session', sessionId },
      throughSeq: cursor,
    })
    const sent = records.filter(
      (r) =>
        r.event.type === 'user/message' &&
        r.event.data.source.kind === 'goal' &&
        r.event.data.source.round > 0,
    )
    assert.equal(sent.length, model.stalledRounds)
    assert(
      !records.some((r) => r.event.type === 'user/message' && r.event.data.source.kind === 'agent-message'),
    )
    if (sent.length === 4)
      assert.equal(records.findLast((r) => r.event.type === 'turn/end').event.data.reason.kind, 'aborted')
    console.log('PASS 原生 Goal 连续三轮无进展自动暂停，未重复交办')
  } finally {
    stall.resolve()
    model.stallHold = undefined
  }
}
