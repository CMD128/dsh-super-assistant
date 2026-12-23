import assert from 'node:assert/strict'
export async function goal({ workspace, create, rpc, ask, model, snapshot, until, requests }) {
  const main = await create(await workspace('目标助理'), 'gw-assistant')
  const project = await workspace('持续推进示例')
  const sessionId = await create(project, 'standard')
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
    await run('创建目标：整理日报布局', 'create', '整理日报布局')
    await until(async () => (await rpc('session/state', { sessionId })).running, '原生 Goal 续行')
    await until(
      async () => (await snapshot()).tasks.some((t) => t.sessionId === sessionId && t.status === 'running'),
      '看板跟踪目标',
    )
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
}
