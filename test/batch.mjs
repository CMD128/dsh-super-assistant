import assert from 'node:assert/strict'

// Real DSH agent loop and inboxes. The synthetic model only chooses tools and holds replies.
export async function batch({ workspace, create, rpc, ask, model, snapshot, until }) {
  const main = await create(await workspace('并行验收主会话'), 'gw-assistant')
  const workspaces = []
  const tasks = []
  for (const [name, body] of [
    ['甲', '整理日报布局'],
    ['乙', '检查文件同步状态'],
    ['丙', '补齐测试'],
  ]) {
    const workspaceId = await workspace('并行验收' + name)
    const sessionId = await create(workspaceId, 'standard')
    workspaces.push({ id: workspaceId, read: true, deliver: true })
    tasks.push({ tool: 'assistant_draft', args: { kind: 'task', workspaceId, sessionId, body } })
  }
  await rpc('gwAssistant/save', {
    revision: (await snapshot()).revision,
    settings: { main, mode: 'unrestricted', reportMode: 'active', reportDelay: 0, sources: [], workspaces },
  })
  const [a, b, c] = tasks
  const marker = '分别交办三项并行验收'
  model.commands.unshift({ marker, ...a, then: { ...b, then: c } })
  const state = (sessionId) => rpc('session/state', { sessionId })
  const idle = async () => until(async () => !(await state(main)).running, '助理空闲')
  const hold = Promise.withResolvers()
  model.hold = hold.promise
  try {
    await ask(c.args.sessionId, '检查文件同步状态，先占用丙')
    await until(async () => (await state(c.args.sessionId)).running, '丙在忙')
    await ask(main, marker)
    await until(
      async () => (await snapshot()).tasks.filter((t) => t.callerId === main && t.live?.ref).length === 2,
      '甲乙同时运行',
    )
    await idle()
    const { cursor } = await state(main)
    const { records } = await rpc('session/events', {
      address: { kind: 'session', sessionId: main },
      throughSeq: cursor,
    })
    const results = records.filter((r) => r.event.type === 'tool/result').map((r) => r.event.data.message)
    assert.deepEqual(
      results.map((r) => r.isError),
      [false, false, true],
    )
    assert.match(JSON.stringify(results[2].content), /忙/)
    assert.equal((await snapshot()).drafts.length, 0)
    await ask(main, '给第一项补充要求：核对出处')
    await until(
      async () =>
        (await state(a.args.sessionId)).queue.some((m) => JSON.stringify(m.content).includes('核对出处')),
      '追加甲',
    )
    await idle()
    await ask(main, '让第二个停一下')
    await until(async () => !(await state(b.args.sessionId)).running, '停止乙')
    assert((await state(a.args.sessionId)).running)
    assert((await state(c.args.sessionId)).running)
  } finally {
    hold.resolve()
    model.hold = undefined
  }
  await until(async () => {
    const rows = (await snapshot()).tasks.filter((t) => t.callerId === main)
    return (
      rows.length === 2 &&
      rows.every((t) => t.reportStatus === 'spoken') &&
      rows.some((t) => t.sessionId === b.args.sessionId && t.status === 'cancelled') &&
      rows.some((t) => t.sessionId === a.args.sessionId && ['completed', 'review'].includes(t.status))
    )
  }, '甲乙各自返回，丙未产生新任务')
  console.log('PASS 一轮三项交办，两项运行，一项忙碌无草稿，按编号补充甲、暂停乙，两份结果回到原主会话')
}
