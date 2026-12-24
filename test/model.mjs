import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'

// Synthetic Messages endpoint. Respond only to the fixture tokens in this test.
export async function model() {
  const requests = []
  const server = http.createServer(async (req, res) => {
    if (req.method !== 'POST') {
      res.writeHead(404)
      res.end()
      return
    }
    const body = []
    for await (const chunk of req) body.push(chunk)
    // Exercise DSH's native inline image path with a Messages-only endpoint.
    if (req.headers['content-type']?.startsWith('multipart/form-data')) {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'Files API unavailable' } }))
      return
    }
    const data = JSON.parse(Buffer.concat(body))
    requests.push(data)
    // DSH can append a separate tool_addition message when leaving a report turn.
    const current = data.messages.slice(data.messages.findLastIndex((m) => m.role === 'assistant') + 1)
    const last = JSON.stringify(current, (_key, value) =>
      typeof value === 'string' ? value.split('本会话最近交办的回执，仅作事实参考')[0] : value,
    )
    const trigger = data.tools?.some((t) => t.name === 'assistant_draft') && !last.includes('tool_result')
    if (
      !last.includes('tool_result') &&
      !trigger &&
      !last.includes('只总结刚才') &&
      /整理日报布局|检查文件同步状态/.test(last)
    )
      await model.hold
    if (last.includes('tool_result') && last.includes('ready')) await model.previewHold
    if (last.includes('tool_result') && last.includes('tracking')) await model.reportHold
    const writer =
      !data.tools?.some((t) => t.name === 'assistant_draft') && data.tools?.some((t) => t.name === 'write')
    let command =
      writer && last.includes('在雏鸟目录下创建 README.md') && !last.includes('tool_result')
        ? { tool: 'write', args: { file_path: '雏鸟/README.md', content: '启动成功' } }
        : trigger && model.commands.find((c) => last.includes(c.marker))
    if (!trigger && !last.includes('tool_result') && last.includes('试读未生成的资料'))
      command = { tool: 'read', args: { file_path: 'missing-fixture.md' } }
    if (
      !last.includes('tool_result') &&
      last.includes('查询画像并回答简短问候') &&
      data.tools?.some((t) => t.name === 'assistant_schedule_memory')
    )
      command = { tool: 'assistant_schedule_memory', args: { query: '问候' } }
    const reporting =
      data.tools?.some((t) => t.name === 'assistant_tasks') &&
      !data.tools.some((t) => t.name === 'assistant_draft') &&
      JSON.stringify(data.messages).includes('两份文件需要确认')
    if (command?.then) model.followup = command.then
    else if (
      last.includes('tool_result') &&
      model.followup &&
      data.tools?.some((t) => t.name === 'assistant_session_control')
    ) {
      command = model.followup
      model.followup = command.then
    }
    if (reporting) await model.answerHold
    const usage = { input_tokens: 10, output_tokens: 10 }
    const stalled = last.includes('</goal_round>') && last.includes('等待校样补齐')
    if (stalled && ++model.stalledRounds >= 4) await model.stallHold
    const text = JSON.stringify(data.system??'').includes('评估私人助理巡查候选')?'{"items":[{"index":0,"summary":"请核对 NAS 备份安排"}]}':stalled ? '暂无进展，缺少输入。' :
      !trigger && last.includes('只补充上一条交办')
        ? '依据：7 项测试通过'
        : !trigger && last.includes('核实校样并给出验证依据')
          ? '校样已完成。'
          : reporting
            ? '比对结果已返回，请核对两份文件。'
            : JSON.stringify(data.system ?? '').includes('生成私人助理交办汇报')
              ? last.includes('新增分析覆盖')
                ? '补充的两项分析已返回。'
                : '未获得补充结果。'
              : JSON.stringify(data.system ?? '').includes('生成私人助理任务简报')
                ? last.includes('NAS')
                  ? '日报布局和 NAS 文件同步比对正在进行，暂时没有需要确认的事项。'
                  : '测试已完成，请核对结果。'
                : !trigger && last.includes('我更希望重点分析文件大小')
                  ? '新增分析覆盖文件大小和修改时间。'
                  : writer && last.includes('Created file') && last.includes('雏鸟/README.md')
                    ? '依据：雏鸟/README.md'
                    : last.includes('检查文件同步状态')
                      ? '文件比对结束，发现两份文件需要确认。'
                      : last.includes('整理日报布局')
                        ? '已整理日报布局。依据：8 项测试通过'
                        : last.includes('补齐测试')
                          ? '依据：12 项测试通过'
                          : last.includes('请只回复首页原生消息已收到')
                            ? '首页消息已收到。'
                            : last.includes('请继续说明下一步安排')
                              ? '下一步先核对项目进度。'
                              : '收到'
    const message = {
      id: 'msg_' + randomUUID(),
      type: 'message',
      role: 'assistant',
      content: [],
      model: data.model,
      stop_reason: null,
      stop_sequence: null,
      usage,
    }
    const stop_reason = command ? 'tool_use' : 'end_turn'
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    function event(type, payload = {}) {
      res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...payload }) + '\n\n')
    }
    event('message_start', { message })
    const block = command
      ? { type: 'tool_use', id: 'tool_' + randomUUID(), name: command.tool, input: {} }
      : { type: 'text', text: '' }
    event('content_block_start', { index: 0, content_block: block })
    event('content_block_delta', {
      index: 0,
      delta: command
        ? { type: 'input_json_delta', partial_json: JSON.stringify(command.args) }
        : { type: 'text_delta', text },
    })
    event('content_block_stop', { index: 0 })
    event('message_delta', { delta: { stop_reason, stop_sequence: null }, usage })
    event('message_stop')
    res.end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, requests, endpoint: 'http://127.0.0.1:' + server.address().port }
}
model.commands = []
