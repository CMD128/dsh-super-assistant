import assert from 'node:assert/strict'
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

export async function handoff({ workspace, create, rpc, ask, model, snapshot, until, requests, temp }) {
  const personal = await workspace('交接助理')
  const workspaceId = await workspace('交接项目')
  const sessionId = await create(workspaceId, 'standard')
  const path = join(temp, '交接测试')
  mkdirSync(path)
  async function switchMain(read) {
    const main = await create(personal, 'gw-assistant')
    await rpc('gwAssistant/save', {
      revision: (await snapshot()).revision,
      settings: {
        main,
        mode: 'unrestricted',
        reportMode: 'board',
        sources: [{ id: '交接测试', path, writable: true }],
        workspaces: read ? [{ id: workspaceId, read: true, deliver: false }] : [],
      },
    })
    return main
  }
  const main = await switchMain(true)
  const body = '采集暂停，下一步核对温度'
  model.commands.unshift({
    marker: '保存项目交接',
    tool: 'assistant_draft',
    args: {
      kind: 'write',
      category: 'project',
      source: '交接测试',
      title: '星湾',
      body,
      workspaceId,
      sessionId,
    },
  })
  const from = requests.length
  await ask(main, '保存项目交接 星湾 ' + body)
  const result = await until(
    () =>
      requests
        .slice(from)
        .find(
          (r) =>
            JSON.stringify(r.messages.at(-1)).includes('tool_result') &&
            JSON.stringify(r.messages).includes('保存项目交接'),
        ),
    '写入交接记录',
  )
  assert.match(JSON.stringify(result.messages.at(-1)), /executed.*true/)
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '交接写入完成')
  assert.equal(readdirSync(join(path, 'gw-assistant', '.records')).length, 1)
  const compact = await rpc('commands/execute', { agentId: main, line: '/compact', submittedAttachments: [] })
  assert.match(JSON.stringify(compact), /Compacted [1-9]/)
  const resumeAt = requests.length
  await ask(main, '接着做星湾')
  const resumed = await until(
    () => requests.slice(resumeAt).find((r) => JSON.stringify(r.messages.at(-1)).includes('接着做星湾')),
    '压缩后交接',
  )
  assert.ok(JSON.stringify(resumed.messages.at(-1)).includes(body))
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '压缩后恢复完成')
  console.log('PASS 原生 /compact 实际压缩，下一轮重新注入项目交接')
  async function recall(read, query = '继续上次的') {
    const next = await switchMain(read)
    const start = requests.length
    await ask(next, query)
    const output = await until(
      () => requests.slice(start).find((r) => JSON.stringify(r.messages.at(-1)).includes(query)),
      '新主会话查找交接',
    )
    await until(async () => !(await rpc('session/state', { sessionId: next })).running, '换主会话结束')
    return JSON.stringify(output.messages)
  }
  assert.ok((await recall(true)).includes(body), '新主会话没有收到交接')
  const other = await switchMain(true)
  const extra = '先校对文案，发布暂缓'
  model.commands.unshift({
    marker: '写入另一个项目',
    tool: 'assistant_draft',
    args: {
      kind: 'write',
      category: 'project',
      source: '交接测试',
      title: '白桦',
      body: extra,
      workspaceId,
      sessionId,
    },
  })
  await ask(other, '记录项目交接 写入另一个项目 白桦 ' + extra)
  await until(() => readdirSync(join(path, 'gw-assistant', '.records')).length === 2, '第二项目交接')
  const ambiguous = await recall(true)
  assert.match(ambiguous, /clarify/)
  assert(!ambiguous.includes(body) && !ambiguous.includes(extra))
  const named = await recall(true, '继续白桦')
  assert(named.includes(extra) && !named.includes(body))
  assert.doesNotMatch(await recall(false), /星湾|采集暂停|白桦|先校对文案/)
  console.log('PASS 同会话多项目模糊请求只列候选，点名后不混入另一项目正文')
  console.log('PASS 从主会话保存只读项目的交接，换 Main 继续，撤权后新对话不含项目资料')
}
