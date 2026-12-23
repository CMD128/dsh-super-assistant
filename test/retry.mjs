import assert from 'node:assert/strict'

// A failed read produces a real tool error without relying on an external search service.
export async function retry({ workspace, create, rpc, ask, model, snapshot, until }) {
  const main = await create(await workspace('重试测试助理'), 'gw-assistant')
  const research = await workspace('重试测试调研'),
    config = await workspace('重试测试配置'),
    busy = await workspace('重试测试忙碌')
  const researchSession = await create(research, 'standard'),
    configSession = await create(config, 'standard'),
    busySession = await create(busy, 'standard')
  await rpc('gwAssistant/save', {
    revision: (await snapshot()).revision,
    settings: {
      main,
      mode: 'unrestricted',
      reportMode: 'board',
      sources: [],
      workspaces: [research, config, busy].map((id) => ({ id, read: true, deliver: true })),
    },
  })
  const job = (workspaceId, sessionId, body) => ({
    tool: 'assistant_draft',
    args: { kind: 'task', workspaceId, sessionId, body },
  })
  model.commands.push({ marker: '试验原交办', ...job(research, researchSession, '试读未生成的资料') })
  await ask(main, '试验原交办')
  const old = await until(
    async () =>
      (await snapshot()).tasks.find(
        (t) => t.sessionId === researchSession && t.ended && t.status === 'review',
      ),
    '收到工具错误',
  )
  assert.match(old.detail, /工具调用失败/)
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '原交办结束')
  const hold = Promise.withResolvers()
  model.hold = hold.promise
  try {
    await ask(busySession, '检查文件同步状态')
    await until(async () => (await rpc('session/state', { sessionId: busySession })).running, '占用目标')
    const marker = '同时交办复验三项'
    model.commands.unshift({
      marker,
      ...job(busy, busySession, '忙碌目标'),
      then: {
        ...job(research, researchSession, '让他再试一下再搜一次？'),
        then: job(config, configSession, '检查模式加载'),
      },
    })
    await ask(main, marker)
    const snap = await until(async () => {
      const s = await snapshot()
      return s.tasks.filter((t) => t.callerId === main && t.ended).length === 3 && s
    }, '后两项送达并回复')
    assert.equal(snap.drafts.length, 0)
    assert(snap.tasks.some((t) => t.sessionId === researchSession && t.previousTaskId === old.id))
    assert(snap.tasks.some((t) => t.sessionId === configSession))
    const { cursor } = await rpc('session/state', { sessionId: main })
    const { records } = await rpc('session/events', {
      address: { kind: 'session', sessionId: main },
      throughSeq: cursor,
    })
    const results = records.filter((r) => r.event.type === 'tool/result').map((r) => r.event.data.message)
    assert.deepEqual(
      results.map((r) => r.isError),
      [false, true, false, false],
    )
    console.log(
      'PASS DSH 原轮工具失败待核对 + 同轮首项忙被拒 + 第二项原会话追问 + 第三项独立交办，零审批草稿',
    )
  } finally {
    hold.resolve()
    model.hold = undefined
  }

  for (const [action, hidden] of [
    ['close', true],
    ['restore', false],
    ['archive', true],
  ]) {
    await until(
      async () => !(await rpc('session/state', { sessionId: main })).running,
      '看板操作前主会话空闲',
    )
    const marker = '请整理看板的原交办 ' + action
    model.commands.unshift({
      marker,
      tool: 'assistant_tasks',
      args: {},
      then: { tool: 'assistant_task_manage', args: { taskId: old.id, action } },
    })
    await ask(main, marker)
    await until(
      async () =>
        (await snapshot()).tasks.some((t) => t.id === old.id && t.status === 'closed' && t.hidden === hidden),
      '看板操作 ' + action,
    )
  }
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '看板操作完成')
  const after = await snapshot()
  assert.equal(after.tasks.filter((t) => t.callerId === main).length, 3)
  assert.equal(after.drafts.length, 0)
  console.log('PASS DSH 无限制助理在主会话核对旧任务、结束跟踪、恢复与归档，未重新交办')
}
