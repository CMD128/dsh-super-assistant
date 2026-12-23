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
  async function recall(read) {
    const next = await switchMain(read)
    const start = requests.length
    await ask(next, '继续上次的')
    const output = await until(
      () => requests.slice(start).find((r) => JSON.stringify(r.messages.at(-1)).includes('继续上次的')),
      '新主会话查找交接',
    )
    await until(async () => !(await rpc('session/state', { sessionId: next })).running, '换主会话结束')
    return JSON.stringify(output.messages)
  }
  assert.ok((await recall(true)).includes(body), '新主会话没有收到交接')
  assert.doesNotMatch(await recall(false), /星湾|采集暂停/)
  console.log('PASS 从主会话保存只读项目的交接，换 Main 继续，撤权后新对话不含项目资料')
}
