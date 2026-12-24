import assert from 'node:assert/strict'
import test from 'node:test'
import { Delivery } from '../src/delivery.ts'

function host() {
  const workspace = {
    path: process.cwd(),
    id: 'alpha',
    title: '项目甲',
    sessionIds: ['s1', 's2', 'old', 'child'],
  }
  const registry = {
    list: () => [workspace],
    get: (id) => (id === workspace.id ? workspace : undefined),
    archivedSessionIds: ['old'],
  }
  const items = [
    {
      sessionId: 's1',
      running: false,
      projections: { values: { title: '改进界面', agentPreset: 'standard' } },
    },
    {
      sessionId: 's2',
      running: true,
      projections: { values: { title: '助理', agentPreset: 'gw-assistant' } },
    },
    { sessionId: 'old', running: false },
    { sessionId: 'child', origin: 'subagent', running: false },
    { sessionId: 'detached', running: false },
  ]
  const controller = { list: async () => ({ items }) }
  const agentPresets = { presetForSession: (session) => session.preset }
  const llm = {}
  const delivery = new Delivery({
    sessionController: controller,
    workingDirectory: {
      host: () => undefined,
      get: (s) => s.cwd ?? s.header.cwd,
      defaultDirectory: process.cwd(),
    },
    workspaceRegistry: registry,
    agentPresets,
    llm,
  })
  return { delivery, controller, workspace, registry, llm }
}

test('可被动发现所属工作区及助理预设，排除归档、子代理与游离会话', async () => {
  const { delivery } = host()
  assert.deepEqual(await delivery.list(), {
    workspaces: [{ id: 'alpha', name: '项目甲' }],
    sessions: [
      { id: 's1', title: '改进界面', workspaceId: 'alpha', busy: false, assistant: false },
      { id: 's2', title: '助理', workspaceId: 'alpha', busy: true, assistant: true },
    ],
  })
})

const request = { callerId: 's2', workspaceId: 'alpha', sessionId: 's1', message: '补测试并回报' }
function sender() {
  const ctx = host()
  const sent = []
  const agent = {
    session: { preset: 'standard', header: { cwd: process.cwd() } },
    status: 'idle',
    inbox: { nextTurn: [], nextStep: [] },
    followup: (message) => sent.push(message),
  }
  ctx.controller.resolveAgent = async () => ({ agent })
  return { ...ctx, sent, agent }
}

test('交办先保存关联，再用助理身份发往独立轮次', async () => {
  const { delivery, sent } = sender()
  let reference
  const result = await delivery.send({
    ...request,
    async beforeSend(ref) {
      assert.equal(sent.length, 0)
      reference = ref
    },
  })
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].source, { kind: 'agent-message', form: 'relay', senderSessionId: 's2' })
  assert.equal(sent[0].content.at(-1).text, request.message)
  assert.ok(sent[0].id)
  assert.deepEqual(reference, { sessionId: 's1', messageId: sent[0].id })
  assert.deepEqual(result, reference)
})

test('目标不属于该工作区、已归档或指向自己时，不激活目标', async () => {
  const { delivery, controller } = sender()
  let calls = 0
  controller.resolveAgent = () => {
    calls++
    throw Error('无法解析')
  }
  for (const sessionId of ['old', 'detached', 's2']) {
    await assert.rejects(delivery.send({ ...request, sessionId }), /目标/)
  }
  assert.equal(calls, 0)
})

test('写入投递记录期间目标变忙、被归档或移出工作区则停止', async () => {
  const { delivery, agent, workspace, registry, sent } = sender()
  await assert.rejects(
    delivery.send({
      ...request,
      beforeSend: async () => {
        agent.status = 'running'
      },
    }),
    /忙/,
  )
  agent.status = 'idle'
  await assert.rejects(
    delivery.send({
      ...request,
      beforeSend: async () => {
        registry.archivedSessionIds.push('s1')
      },
    }),
    /目标/,
  )
  registry.archivedSessionIds.pop()
  await assert.rejects(
    delivery.send({
      ...request,
      beforeSend: async () => {
        workspace.sessionIds = []
      },
    }),
    /目标/,
  )
  assert.equal(sent.length, 0)
})

test('指定创建普通会话时仅使用选定工作区，保存新会话 ID 后才发送', async () => {
  const { delivery, workspace, controller, sent } = sender()
  controller.create = async ({ workspaceId }) => {
    assert.equal(workspaceId, 'alpha')
    workspace.sessionIds.push('s3')
    return { sessionId: 's3' }
  }
  const names = []
  controller.rename = async (args) => {
    assert.equal(sent.length, 0)
    names.push(args)
  }
  const result = await delivery.send({ ...request, sessionId: '', title: '核查测试' })
  assert.deepEqual(names, [{ sessionId: 's3', title: '核查测试' }])
  assert.equal(result.sessionId, 's3')
  assert.equal(result.messageId, sent[0].id)
  await assert.rejects(delivery.send({ ...request, sessionId: '', message: '  ' }), /空/)
  assert.equal(sent.length, 1)
})

test('新项目首个会话同步命名，给已有会话追加交办不改名', async () => {
  const { delivery, workspace, controller } = sender()
  controller.create = async ({ agentPreset }) => {
    workspace.sessionIds.push('s3')
    return { sessionId: 's3', agentPreset }
  }
  const names = []
  controller.rename = async (args) => names.push(args)
  await delivery.createSession('alpha', 'standard', '旅程规划')
  await delivery.send({ ...request, title: '不应覆盖' })
  assert.deepEqual(names, [{ sessionId: 's3', title: '旅程规划' }])
})

test('新会话命名失败时告知已创建的会话 ID，未送出任务', async () => {
  const { delivery, workspace, controller, sent } = sender()
  controller.create = async () => {
    workspace.sessionIds.push('s3')
    return { sessionId: 's3' }
  }
  controller.rename = async () => {
    throw Error('标题服务不可用')
  }
  await assert.rejects(
    delivery.send({ ...request, sessionId: '', title: '核查测试' }),
    /s3 已创建，命名失败，消息未发送/,
  )
  assert.equal(sent.length, 0)
})

const start = (turn) => ({ type: 'turn/start', data: { turn } })
const input = (id) => ({ type: 'user/message', data: { id } })
const answer = (turn, text) => ({
  type: 'assistant/message',
  data: { turn, message: { content: [{ type: 'text', text }] } },
})
const end = (turn, kind) => ({ type: 'turn/end', data: { turn, reason: { kind } } })

function history(events, state = {}) {
  const { delivery, controller } = host()
  controller.state = async () => ({
    running: false,
    pendingInput: [],
    queue: null,
    cursor: events.length - 1,
    ...state,
  })
  controller.events = async ({ address, throughSeq, beforeSeq }) => {
    assert.deepEqual(address, { kind: 'session', sessionId: 's1' })
    assert.equal(throughSeq, events.length - 1)
    const hi = beforeSeq ?? events.length
    const lo = Math.max(0, hi - 3)
    return {
      cursor: throughSeq,
      records: events.slice(lo, hi).map((e, i) => ({
        type: 'event',
        event: { seq: lo + i, ...e },
      })),
      hasMore: lo > 0,
    }
  }
  return delivery
}

test('跟踪自己的回执，跨页恢复时只取关联轮次，不误用后来消息', async () => {
  const delivery = history([
    start(1),
    input('mine'),
    answer(1, '3 项测试通过'),
    end(1, 'completed'),
    start(2),
    input('other'),
    answer(2, '其他内容'),
    end(2, 'error'),
  ])
  const result = await delivery.inspect('s1', 'mine')
  assert.equal(result.status, 'completed')
  assert.match(result.detail, /3 项测试通过/)
  assert.doesNotMatch(result.detail, /其他内容/)
  assert.equal((await delivery.inspect('s1', 'lost')).status, 'review')
})

test('送达、运行和等待输入三者独立，未知输入不能认领当前工作', async () => {
  const queued = history([], { queue: [{ id: 'mine' }], running: true })
  assert.equal((await queued.inspect('s1', 'mine')).status, 'delivered')
  const events = [start(4), input('mine')]
  const active = history(events, { running: true })
  assert.equal((await active.inspect('s1', 'mine')).status, 'running')
  const blocked = history(events, { pendingInput: ['approval'], running: true })
  assert.equal((await blocked.inspect('s1', 'mine')).status, 'blocked')
  assert.equal((await blocked.inspect('s1', 'lost')).status, 'review')
})

test('失败、取消、受阻、超限与中断通过轮次结局判断，截断的消息不算完成', async () => {
  for (const [kind, status] of [
    ['error', 'failed'],
    ['aborted', 'cancelled'],
    ['blocked', 'blocked'],
    ['max-tokens', 'review'],
    ['interrupted', 'review'],
  ]) {
    const delivery = history([start(1), input('mine'), answer(1, '3 项测试通过'), end(1, kind)])
    assert.equal((await delivery.inspect('s1', 'mine')).status, status)
  }
})

test('仅把可核对的结果标作完成，空泛或相互矛盾的回报保留待核对', async () => {
  for (const [reply, status] of [
    ['已完成', 'review'],
    ['依据：暂无', 'review'],
    ['证据：全部完成', 'review'],
    ['依据：npm test，3 项测试通过，1 项失败', 'review'],
    ['3 passed, 1 failed', 'review'],
    ['未完成，3 项测试通过', 'review'],
    ['**未完成项：** 无。\n依据：清单.txt 中 14 + 27 + 32 = 73', 'completed'],
    ['没有未完成项。\n依据：清单.txt 逐行核对', 'completed'],
    ['未完成项：无法核对。\n依据：清单.txt', 'review'],
    ['未完成项：无。测试未通过。\n依据：清单.txt', 'review'],
    ['依据：npm test 未通过', 'review'],
    ['1/3 项测试通过', 'review'],
    ['依据：测试报告缺失 reports/test.md', 'review'],
    ['依据：npm test，8 项测试通过，0 项失败', 'completed'],
    ['依据：npm test，0 项测试通过', 'review'],
    ['依据：npm test，3 passed, 0 failed', 'completed'],
    ['覆盖情况已记录。\n证据：docs/report.md', 'completed'],
    ['结果 12/12 通过', 'completed'],
  ]) {
    const delivery = history([start(1), input('mine'), answer(1, reply), end(1, 'completed')])
    assert.equal((await delivery.inspect('s1', 'mine')).status, status, reply)
  }
})

test('工具被拒绝或同轮收到其他用户插话时不直接认领成果', async () => {
  for (const conflict of [
    { type: 'tool/result', data: { turn: 1, message: { isError: true } } },
    { type: 'user/message', data: { id: 'other', source: { kind: 'user' } } },
    { type: 'user/message', data: { id: 'other', source: { kind: 'agent-message' } } },
  ]) {
    const delivery = history([
      start(1),
      input('mine'),
      conflict,
      answer(1, '3 项测试通过'),
      end(1, 'completed'),
    ])
    const result = await delivery.inspect('s1', 'mine')
    assert.equal(result.status, 'review')
    assert.doesNotMatch(result.detail, /3 项测试通过/)
  }
})

test('列表缓存和实际目标预设不同时，禁止助理向助理投递', async () => {
  const { delivery, agent, sent } = sender()
  agent.session.preset = 'gw-assistant'
  await assert.rejects(delivery.send(request), /助理/)
  assert.equal(sent.length, 0)
})

test('投递后收件箱已领取、消息尚未进入历史的一瞬间仍有收件依据', async () => {
  const events = [
    { type: 'agent/inbox/spliced', data: { target: 'next-turn', inserted: [{ id: 'mine' }] } },
    start(1),
    { type: 'agent/inbox/spliced', data: { target: 'next-turn', inserted: [], removedCount: 1 } },
  ]
  const active = history(events, { running: true, queue: [] })
  assert.equal((await active.inspect('s1', 'mine')).status, 'delivered')
  const cold = history([...events, end(1, 'interrupted')])
  assert.equal((await cold.inspect('s1', 'mine')).status, 'review')
})

test('A3 运行中也能分开读取本人原话、转交、目标和最近进度，不输出工具参数与隐藏内容', async () => {
  const { delivery, controller } = host()
  const msg = (kind, text) => ({
    type: 'user/message',
    data: { source: { kind }, content: [{ type: 'text', text }] },
  })
  const records = [
    start(1),
    msg('user', '检查整机'),
    msg('time-context', '隐去时间上下文'),
    msg('agent-message', '转发的要求'),
    msg('user', '只读，别改配置'),
    { type: 'tool/call', data: { name: 'bash', arguments: '隐去命令' } },
    {
      type: 'assistant/message',
      data: {
        message: {
          content: [
            { type: 'thinking', text: '隐去推理' },
            { type: 'text', text: '已检查服务' },
          ],
        },
      },
    },
  ].map((e, seq) => ({ event: { ...e, seq, time: 100 + seq } }))
  controller.state = async () => ({ cursor: 6, running: true, pendingInput: ['approval'], queue: [] })
  controller.events = async ({ throughSeq, beforeSeq }) => {
    assert.equal(throughSeq, 6)
    return beforeSeq === undefined
      ? { records: records.slice(5), hasMore: true }
      : { records: records.slice(0, 5), hasMore: false }
  }
  controller.projections = async () => ({
    kind: 'sequenced',
    asOfSeq: 6,
    values: {
      goal: { goal: { objective: '全机核查', phase: 'active' } },
      todos: [{ content: '查服务', status: 'completed' }],
    },
  })
  const status = await delivery.status('s1')
  assert.equal(status.goal.objective, '全机核查')
  assert.equal(status.todos[0].content, '查服务')
  assert.deepEqual(
    status.instructions.map((m) => m.text),
    ['检查整机', '只读，别改配置'],
  )
  assert.equal(status.instructions.at(-1).seq, 4)
  assert.equal(status.lastReply.text, '已检查服务')
  assert.equal(status.lastTool.name, 'bash')
  assert.equal(status.pending[0], 'approval')
  assert.equal(status.lastActivity, 106)
  assert.doesNotMatch(JSON.stringify(status), /隐去/)
  const page = await delivery.history('s1', 5)
  assert.equal(page.messages.find((m) => m.role === 'relay').text, '转发的要求')
  assert.doesNotMatch(JSON.stringify(page), /隐去/)
})

test('A3 长提示词后半段也能命中，转交消息去掉 DSH 封套且与用户原话分开', async () => {
  const { delivery, controller } = host()
  const senderSessionId = 'session-test'
  const messages = [
    ['user', '前'.repeat(1800) + '关键限制是只读'],
    ['agent-message', '另一项工作'],
  ]
  controller.state = async () => ({ cursor: 2 })
  controller.events = async () => ({
    hasMore: false,
    records: messages.map(([kind, text], seq) => ({
      event: {
        seq,
        type: 'user/message',
        data: {
          source: { kind, senderSessionId },
          content: [
            ...(kind === 'user' ? [] : [{ type: 'text', text: 'Session session-test sent a message: ' }]),
            { type: 'text', text },
          ],
        },
      },
    })),
  })
  const page = await delivery.history('s1', undefined, '只读')
  assert.match(page.messages[0].text, /关键限制是只读/)
  assert.equal(page.messages[1].text, '另一项工作')
})

test('D2 最近一次调用只认同一步的对应回执，隐藏工具参数和返回正文', async () => {
  const call = {
    type: 'tool/call',
    data: { turn: 2, step: 3, callId: 'c', name: 'write', arguments: '隐去参数' },
  }
  const result = {
    type: 'tool/result',
    data: { turn: 2, step: 3, message: { toolCallId: 'c', isError: false, content: '隐去结果' } },
  }
  for (const [records, expected] of [
    [[call], '仅调用'],
    [[call, { ...result, data: { ...result.data, step: 4 } }], '仅调用'],
    [
      [call, { ...result, data: { ...result.data, message: { toolCallId: 'other', isError: false } } }],
      '仅调用',
    ],
    [[call, result], '工具返回正常'],
    [
      [call, { ...result, data: { ...result.data, message: { toolCallId: 'c', isError: true } } }],
      '工具返回错误',
    ],
  ]) {
    const page = await history(records).history('s1')
    assert.equal(page.lastTool.evidence, expected)
    assert.doesNotMatch(JSON.stringify(page), /隐去/)
  }
})

test('看板只取本次交办的执行者进展，混入其他消息后不显示', async () => {
  const seq = [start(1), input('mine'), answer(1, '完成了输入检查，正在跑测试。')]
  const active = history(seq, { running: true })
  const live = await active.inspect('s1', 'mine', true)
  assert.equal(live.status, 'running')
  assert.match(live.progress, /正在跑测试/)
  assert.equal((await active.inspect('s1', 'mine', false)).progress, undefined)
  const mixed = history(
    [
      ...seq,
      { type: 'user/message', data: { id: 'other', source: { kind: 'user' } } },
      answer(1, '其他内容'),
    ],
    { running: true },
  )
  assert.equal((await mixed.inspect('s1', 'mine', true)).progress, undefined)
})

test('写入返回正常后读取报错，说明待核对的具体步骤，不能当作独立验收', async () => {
  const call = (id, name) => ({ type: 'tool/call', data: { turn: 1, step: id, callId: String(id), name } })
  const result = (id, isError) => ({
    type: 'tool/result',
    data: { turn: 1, step: id, message: { toolCallId: String(id), isError } },
  })
  const seq = [
    start(1),
    input('mine'),
    call(1, 'write'),
    result(1, false),
    call(2, 'read'),
    result(2, true),
    answer(1, '依据：README.md'),
    end(1, 'completed'),
  ]
  const outcome = await history(seq).inspect('s1', 'mine', true)
  assert.equal(outcome.status, 'review')
  assert.match(outcome.progress, /写入工具返回正常.*读取失败/)
  assert.equal((await history(seq).inspect('s1', 'mine', false)).progress, undefined)
})

test('文字交付区分两句回复和仅有计划，均由用户核对', async () => {
  const message = {
    ...input('mine'),
    data: { id: 'mine', content: [{ type: 'text', text: '列出两项验收标准，仅回复两句话' }] },
  }
  for (const [text, reason] of [
    ['按钮无错位。列表无截断。', /已收到文字回复/],
    ['我会先查资料。之后再给你清单。', /执行方描述了计划/],
  ]) {
    const outcome = await history([start(1), message, answer(1, text), end(1, 'completed')]).inspect(
      's1',
      'mine',
    )
    assert.equal(outcome.status, 'review')
    assert.match(outcome.detail, reason)
    assert(outcome.detail.includes(text))
  }
})

test('62 次重复的中断现场可跨页核对，原命令和结果不进入摘要', async () => {
  const events = [start(1), input('mine')]
  for (let step = 1; step <= 62; step++) {
    const time = step * 7000
    events.push(
      {
        type: 'tool/call',
        time,
        data: {
          name: 'bash',
          arguments: '{"command":"secret-command"}',
          turn: 1,
          step,
          callId: String(step),
        },
      },
      {
        type: 'tool/result',
        time,
        data: {
          turn: 1,
          step,
          message: {
            toolCallId: String(step),
            isError: false,
            content: [{ type: 'text', text: 'private-output' }],
          },
        },
      },
    )
  }
  events.push(end(1, 'aborted'))
  const delivery = history(events)
  const result = await delivery.inspect('s1', 'mine', true)
  assert.equal(result.status, 'cancelled')
  assert.match(result.detail, /62 次/)
  assert.doesNotMatch(result.detail, /secret-command|private-output/)
  assert.doesNotMatch((await delivery.inspect('s1', 'mine', false)).detail, /62 次/)
})

test('宿主自动补入时间信息不打断同一轮的重复检测', async () => {
  const events = [start(1), input('mine')]
  for (let step = 1; step <= 7; step++) {
    const time = step * 7000
    if (step === 5)
      events.push({ type: 'user/message', time, data: { id: 'clock', source: { kind: 'time-context' } } })
    events.push(
      {
        type: 'tool/call',
        time,
        data: { name: 'bash', arguments: '{"command":"inspect"}', turn: 1, step, callId: String(step) },
      },
      {
        type: 'tool/result',
        time,
        data: {
          turn: 1,
          step,
          message: { toolCallId: String(step), isError: false, content: [{ type: 'text', text: 'done' }] },
        },
      },
    )
  }
  events.push(end(1, 'aborted'))
  assert.match((await history(events).inspect('s1', 'mine', true)).detail, /7 次/)
})

test('交办结果只回原助理，归档、预设变更和加载时撤权均阻止写入', async () => {
  const { delivery, controller, agent, registry } = sender()
  let count = 0
  controller.resolveAgent = async (id) => {
    assert.equal(id, 's2')
    count++
    return { agent }
  }
  const post = (ok = () => true) => delivery.postResult('s2', 't', 1, ok)
  await post()
  assert.equal(count, 1)
  agent.session.preset = 'gw-assistant'
  await post(() => false)
  assert.equal(count, 1)
  let checks = 0
  await post(() => ++checks === 1)
  assert.equal(checks, 2)
  assert.equal(count, 2)
  registry.archivedSessionIds.push('s2')
  await post()
  assert.equal(count, 2)
})

test('视频分析长答复的结论和文件路径能自动回传，超长时明确提示', async () => {
  const text = '视频已保存。\n' + '分析段落。'.repeat(120) + '\n结论：评论主要讨论封面。\n依据：封面.png'
  const delivered = async (reply) =>
    history([start(1), input('mine'), answer(1, reply), end(1, 'completed')]).inspect('s1', 'mine', true)
  assert.match((await delivered(text)).detail, /封面.png/)
  assert.match((await delivered(text.repeat(20))).detail, /原会话/)
})

test('带工具错误的原轮已结束只影响结论，丢失输入不能视作已结束', async () => {
  const delivery = history([
    start(1),
    input('mine'),
    { type: 'tool/result', data: { turn: 1, step: 1, message: { isError: true } } },
    answer(1, '依据：report.md'),
    end(1, 'completed'),
  ])
  const result = await delivery.inspect('s1', 'mine')
  assert.equal(result.status, 'review')
  assert.equal(result.ended, true)
  assert.equal((await delivery.inspect('s1', 'lost')).ended, undefined)
})

test('仅同一检索在后续步骤成功且有交付依据时恢复，其他查询和写入错误仍需核对', async () => {
  const run = (step, name, args, isError) => [
    {
      type: 'tool/call',
      data: { turn: 1, step, callId: String(step), name, arguments: JSON.stringify({ query: args }) },
    },
    { type: 'tool/result', data: { turn: 1, step, message: { toolCallId: String(step), isError } } },
  ]
  for (const [name, query, reply, expected] of [
    ['web_search', '甲', '依据：report.md', 'completed'],
    ['web_search', '乙', '依据：report.md', 'review'],
    ['web_search', '甲', '已完成', 'review'],
    ['write', '甲', '依据：report.md', 'review'],
    ['web_search', '乙', '部分完成，已保存摘要，外部数据未核实。', 'partial'],
  ]) {
    const delivery = history([
      start(1),
      input('mine'),
      ...run(1, name, '甲', true),
      ...run(2, name, query, false),
      answer(1, reply),
      end(1, 'completed'),
    ])
    assert.equal((await delivery.inspect('s1', 'mine', true)).status, expected)
  }
})

test('跨会话转交真实图片块，纯文本目标拒绝整条消息', async () => {
  const { delivery, sent, agent, llm } = sender()
  const image = { attachmentId: 'img', mediaType: 'image/png', width: 10, height: 10, bytes: 91 }
  agent.model = { current: () => ({ provider: 'local', model: 'fixture' }) }
  llm.resolveModelInfo = async () => ({ inputModalities: ['text'] })
  await assert.rejects(delivery.send({ ...request, images: [image] }), /图片/)
  assert.equal(sent.length, 0)
  llm.resolveModelInfo = async () => ({ inputModalities: ['text', 'image'] })
  await delivery.send({ ...request, images: [image] })
  assert.deepEqual(sent[0].content.at(-1), { type: 'image', attachment: image })
})

function failedStartup() {
  const enqueue = {
    type: 'agent/inbox/spliced',
    data: { target: 'next-turn', start: 0, inserted: [{ id: 'mine' }] },
  }
  const take = { target: 'next-turn', start: 0, inserted: [], removedCount: 1 }
  return [
    enqueue,
    start(1),
    { type: 'agent/inbox/spliced', data: take },
    enqueue,
    {
      type: 'turn/end',
      data: {
        turn: 1,
        reason: {
          kind: 'error',
          error: {
            code: 'UNKNOWN',
            message:
              'working-directory: directory does not exist: "/test/example"; the current working directory "/test/example" is also unavailable',
          },
        },
      },
    },
    { type: 'agent/inbox/spliced', data: { ...take, outcome: 'canceled' } },
  ]
}

test('启动失败退回队列后已撤销，释放旧任务并告知目录失效', async () => {
  const delivery = history(failedStartup(), { queue: [] })
  const result = await delivery.inspect('s1', 'mine', true)
  assert.equal(result.status, 'failed')
  assert.match(result.detail, /工作目录/)
  assert(!result.detail.includes('/test/example'))
})

test('同一消息仍在排队、撤销的是别的槽位、替换另一个输入或没有撤销证据时不解锁', async () => {
  const events = failedStartup()
  const pending = history(events.slice(0, -1), { queue: [{ id: 'mine' }] })
  assert.equal((await pending.inspect('s1', 'mine')).status, 'delivered')
  for (const patch of [
    { start: 1 },
    { target: 'next-step' },
    { inserted: [{ id: 'replacement' }] },
    { outcome: undefined },
  ]) {
    const log = failedStartup()
    Object.assign(log.at(-1).data, patch)
    assert.equal((await history(log).inspect('s1', 'mine')).status, 'review')
  }
  assert.equal((await history(events.slice(0, -1)).inspect('s1', 'mine')).status, 'review')
  const cold = await history([...events, start(2), input('other'), end(2, 'completed')]).inspect(
    's1',
    'mine',
    true,
  )
  assert.equal(cold.status, 'failed')
  assert.match(cold.detail, /工作目录/)
})

test('助理结束跟踪前检查目标运行状态、待输入和冷热队列，读不到队列时拒绝', async () => {
  const { delivery, controller } = host()
  const state = { running: false, pendingInput: [], queue: [] }
  controller.state = async () => state
  const idle = () => delivery.idleForReview('a')
  assert.equal(await idle(), true)
  state.running = true
  assert.equal(await idle(), false)
  state.running = false
  state.pendingInput = ['approval']
  assert.equal(await idle(), false)
  state.pendingInput = []
  state.queue = [{ id: 'm' }]
  assert.equal(await idle(), false)
  state.queue = null
  controller.projections = async () => ({ kind: 'missing' })
  assert.equal(await idle(), false)
  const inbox = { 'next-turn': [], 'next-step': [{ id: 'm' }] }
  controller.projections = async () => ({ kind: 'sequenced', values: { inbox } })
  assert.equal(await idle(), false)
  inbox['next-step'] = []
  assert.equal(await idle(), true)
})

test('目标工作目录失效时在创建会话、登记任务和入队前拒绝，不影响目录已切换的会话', async () => {
  const { delivery, agent, workspace, controller, sent } = sender()
  workspace.path = process.cwd() + '/absent-' + crypto.randomUUID()
  agent.session.header = { cwd: workspace.path }
  let created = false
  controller.create = async () => {
    created = true
    throw Error('错误建会话')
  }
  const attempt = {
    ...request,
    beforeSend: async () => {
      throw Error('错误登记')
    },
  }
  await assert.rejects(delivery.send(attempt), /工作目录不存在/)
  await assert.rejects(delivery.send({ ...attempt, sessionId: '' }), /工作目录不存在/)
  assert.equal(created, false)
  assert.equal(sent.length, 0)
  agent.session.cwd = process.cwd()
  await delivery.send(request)
  assert.equal(sent.length, 1)
})

test('不同文件读取出错后执行方仍有交付，回执保留错误与答复并限制目标归属', async () => {
  const seq = [
    start(1),
    input('mine'),
    { type: 'tool/result', data: { turn: 1, step: 1, message: { toolCallId: 'x', isError: true } } },
  ]
  const result = (read, mixed = false) =>
    history([
      ...seq,
      ...(mixed ? [{ type: 'user/message', data: { id: 'other', source: { kind: 'user' } } }] : []),
      answer(1, '结果为 84，已保存到 result.txt'),
      end(1, 'completed'),
    ]).inspect('s1', 'mine', read)
  const out = await result(true)
  assert.equal(out.status, 'review')
  assert.match(out.detail, /工具调用失败/)
  assert.match(out.detail, /结果为 84/)
  assert.doesNotMatch((await result(false)).detail, /84/)
  assert.doesNotMatch((await result(true, true)).detail, /84/)
})

test('已完成的常见表达在缺少依据时可补问，保留待核对', async () => {
  for (const text of ['已完成', '已经完成', '未完成项：无。已经完成']) {
    const response = await history([start(1), input('mine'), answer(1, text), end(1, 'completed')]).inspect(
      's1',
      'mine',
    )
    assert.equal(response.status, 'review')
    assert.equal(response.missingEvidence, true, text)
  }
})

test('仅按所属轮次的宿主错误码报告受阻类型，不转发错误原文或误把限流当欠费', async () => {
  for (const [code, match] of [
    ['AUTH', /权限/],
    ['ACCOUNT_QUOTA', /额度/],
    ['QUOTA', /额度/],
    ['WORKING_DIRECTORY_UNAVAILABLE', /工作目录/],
    ['RATE_LIMIT', /限流/],
    ['other', /执行失败/],
  ]) {
    const terminal = end(1, 'error')
    terminal.data.reason.error = { code, message: '私人原文，余额不足' }
    const api = history([start(1), input('mine'), terminal])
    const failed = await api.inspect('s1', 'mine', true)
    assert.equal(failed.status, 'failed')
    assert.match(failed.detail, match)
    assert.doesNotMatch(failed.detail, /原文|余额/)
    assert.doesNotMatch((await api.inspect('s1', 'mine', false)).detail, /权限|额度|工作目录|限流/)
  }
})
test('审批与问题等待关联当前输入，模型说在等待不等于宿主待输入', async () => {
  for (const type of ['approval', 'question']) {
    const events = [start(4), input('mine'), answer(4, '等待用户审批')]
    const pending = await history(events, { running: true, pendingInput: [type] }).inspect('s1', 'mine', true)
    assert.equal(pending.waiting, true)
    const normal = await history(events, { running: true }).inspect('s1', 'mine', true)
    assert.equal(normal.waiting, undefined)
  }
})

test('回报明确受阻时不再自动索取证据，保留原话供核对', async () => {
  for (const reason of [
    '余额不足',
    '认证失败',
    '工作目录不可用',
    '没有新进展',
    '配额耗尽',
    '服务限流',
    'no progress',
    'quota exceeded',
  ]) {
    const detail = '代码已完成，' + reason
    const r = await history([start(1), input('mine'), answer(1, detail), end(1, 'completed')]).inspect(
      's1',
      'mine',
      true,
    )
    assert.equal(r.status, 'review')
    assert(r.detail.includes(detail))
    assert.equal(r.missingEvidence, undefined, reason)
  }
})
