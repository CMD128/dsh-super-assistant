import assert from 'node:assert/strict'

export async function ownership({ workspace, create, rpc, ask, model, snapshot, until }) {
  const main = await create(await workspace('目标接管测试'), 'gw-assistant')
  const project = await workspace('已有用户目标')
  const sessionId = await create(project, 'standard')
  const settings = {
    main,
    mode: 'unrestricted',
    reportMode: 'board',
    sources: [],
    workspaces: [{ id: project, read: true, deliver: true }],
  }
  await rpc('gwAssistant/save', { settings, revision: (await snapshot()).revision })
  const hold = Promise.withResolvers()
  model.hold = hold.promise
  try {
    const { ref } = await rpc('goals/create', { agentId: sessionId, request: { objective: '整理日报布局' } })
    await until(async () => (await rpc('session/state', { sessionId })).running, '原生用户目标已启动')
    const marker = '请暂停用户创建的目标'
    const tool = 'assistant_goal'
    model.commands.unshift({
      marker,
      tool,
      args: { sessionId, action: 'get' },
      then: { tool, args: { sessionId, action: 'pause' } },
    })
    const read = () => rpc('goals/get', { agentId: sessionId })
    await ask(main, marker)
    await until(async () => (await read()).phase === 'paused', '暂停已有目标')
    assert.equal((await read()).id, ref.id)
    await until(async () => !(await rpc('session/state', { sessionId: main })).running, '暂停结束')
    const resume = '请恢复刚才的目标'
    model.commands.unshift({
      marker: resume,
      tool,
      args: { sessionId, action: 'get' },
      then: { tool, args: { sessionId, action: 'resume' } },
    })
    await ask(main, resume)
    await until(
      async () => (await snapshot()).tasks.some((t) => t.goal?.id === ref.id && t.status === 'running'),
      '已登记恢复后的目标',
    )
    const { id, revision } = await read()
    await rpc('goals/complete', { agentId: sessionId, ref: { id, revision } })
    const task = await until(
      async () => (await snapshot()).tasks.find((t) => t.goal?.id === id && t.status === 'completed'),
      '原生完成状态回写',
    )
    assert.match(task.detail, /尚未独立验收/)
    console.log('PASS 管理用户创建的原生目标，用户手动标为完成后保留验收边界')
  } finally {
    hold.resolve()
    model.hold = undefined
  }
}
