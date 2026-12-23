import assert from 'node:assert/strict'

export async function scheduledMemory({ workspace, create, rpc, ask, model, snapshot, until, requests }) {
  const current = await snapshot()
  const main = current.settings.main
  const workspaceId = await workspace('定时记忆')
  const sessionId = await create(workspaceId, 'standard')
  await rpc('gwAssistant/save', {
    revision: current.revision,
    settings: {
      ...current.settings,
      scheduleMemory: true,
      workspaces: [{ id: workspaceId, read: true, deliver: true }],
    },
  })
  const marker = '查询画像并回答简短问候'
  const fact = '问候使用蓝色小花'
  model.commands.unshift({
    marker: '记住个人事实',
    tool: 'assistant_draft',
    args: { kind: 'write', category: 'fact', title: '问候', body: fact, source: '交接测试' },
  })
  await ask(main, '记住个人事实 ' + fact)
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '保存问候')
  const from = requests.length
  model.commands.unshift({
    marker: '在定时记忆设定时任务',
    tool: 'assistant_schedule',
    args: { action: 'create', title: '早安测试', when: '3秒后', body: marker, workspaceId, sessionId },
  })
  await ask(main, '在定时记忆设定时任务，3秒后：' + marker)
  const run = await until(
    () =>
      requests
        .slice(from)
        .find(
          (r) =>
            !r.tools?.some((t) => t.name === 'assistant_draft') &&
            JSON.stringify(r.messages.at(-1)).includes(marker),
        ),
    '普通会话收到定时投递',
  )
  assert(
    run.tools.some((t) => t.name === 'assistant_schedule_memory'),
    '本次定时执行缺少只读工具',
  )
  const result = await until(
    () =>
      requests
        .slice(from)
        .find(
          (r) =>
            r.tools?.some((t) => t.name === 'assistant_schedule_memory') &&
            JSON.stringify(r.messages.at(-1)).includes('tool_result'),
        ),
    '执行模型查询记忆',
  )
  assert(
    JSON.stringify(result.messages.at(-1)).includes(fact),
    JSON.stringify(result.messages.at(-1)).slice(-450),
  )
  await until(async () => !(await rpc('session/state', { sessionId })).running, '定时执行结束')
  await ask(sessionId, '回到普通对话')
  const later = await until(
    () => requests.slice(from).find((r) => JSON.stringify(r.messages.at(-1)).includes('回到普通对话')),
    '普通对话',
  )
  assert(!later.tools.some((t) => t.name === 'assistant_schedule_memory'))
  console.log('PASS 仅原生计划的执行轮可读最新画像，回到同一会话普通对话后收回工具')
}
