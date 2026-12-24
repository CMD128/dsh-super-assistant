import test from 'node:test'
import assert from 'node:assert/strict'
import { Delivery } from '../src/delivery.ts'

function live() {
  const events = []
  const add = (type, data = {}, time = 0) => events.push({ type, data, seq: events.length, time })
  const begin = (id) => {
    add('turn/start')
    add('user/message', { id, source: { kind: 'user' } })
  }
  begin('a')
  const session = {
    id: 's',
    get seq() {
      return events.length
    },
    readEvents: async (a, b) => events.slice(a, b),
  }
  const agent = { session, status: 'running', inbox: { nextStep: [], nextTurn: [] } }
  const calls = []
  const ctx = {
    agents: { get: () => agent },
    agentPresets: { presetForSession: () => 'standard' },
    workspaceRegistry: { get: () => ({ sessionIds: ['s'] }), archivedSessionIds: [] },
    sessionController: {
      cancel: (r) => {
        calls.push(r)
        return { accepted: true }
      },
    },
  }
  return { agent, add, begin, calls, delivery: new Delivery(ctx) }
}
test('停止只请求一次，旧轮次不能中断后来开启的轮次', async () => {
  const { add, begin, calls, delivery } = live()
  const { ref } = await delivery.live('s')
  const act = () => delivery.control(ref, 'stop', () => true)
  assert.equal((await act()).state, 'requested')
  await assert.rejects(act(), /已请求/)
  add('turn/end')
  begin('b')
  await assert.rejects(act(), /变化/)
  assert.deepEqual(calls, [{ sessionId: 's' }])
})

test('六次相同操作且持续三十秒才提醒，不暴露参数，结果变化即重置', async () => {
  const { delivery, add } = live()
  const pair = (step, time, result = 'private-data') => {
    add(
      'tool/call',
      {
        name: 'bash',
        turn: 1,
        step,
        callId: String(step),
        arguments: JSON.stringify({ command: 'secret-input', description: '步骤' + step }),
      },
      time,
    )
    add(
      'tool/result',
      {
        turn: 1,
        step,
        message: { toolCallId: String(step), content: [{ type: 'text', text: result }], isError: false },
      },
      time,
    )
  }
  for (let i = 0; i < 6; i++) pair(i, i * 5000)
  assert.equal((await delivery.live('s')).alert, false)
  pair(6, 31000)
  const observed = await delivery.live('s')
  assert.equal(observed.alert, true)
  assert.match(observed.activity, /7 次/)
  assert.doesNotMatch(JSON.stringify(observed), /secret-input|private-data/)
  pair(7, 38000, 'different')
  assert.equal((await delivery.live('s')).alert, false)
})

test('监视期间的汇报请求带真实来源且不重发', async () => {
  const { delivery, agent, add } = live()
  const sent = []
  agent.steer = (m) => {
    agent.inbox.nextStep.push(m)
    sent.push(m)
  }
  const { ref } = await delivery.live('s')
  await delivery.control(ref, 'report', () => true, 'main')
  assert.equal(sent[0].source.kind, 'agent-message')
  assert.equal(sent[0].source.senderSessionId, 'main')
  await assert.rejects(
    delivery.control(ref, 'report', () => true, 'main'),
    /排队/,
  )
  agent.inbox.nextStep = []
  add('user/message', sent[0])
  assert((await delivery.live('s', 'a')).ref)
  await assert.rejects(
    delivery.control(ref, 'stop', () => true),
    /变化/,
  )
})

test('达到十二次和一分钟仍默认只提醒，明确开启后需再核对同一轮与重复段', async () => {
  const { delivery, add, calls } = live()
  for (let i = 1; i <= 12; i++) {
    add(
      'tool/call',
      { turn: 1, step: i, callId: String(i), name: 'bash', arguments: '{"command":"echo x"}' },
      6000 * i,
    )
    add(
      'tool/result',
      {
        turn: 1,
        step: i,
        message: { toolCallId: String(i), isError: false, content: [{ type: 'text', text: 'x' }] },
      },
      6000 * i,
    )
  }
  const liveRow = await delivery.live('s', 'a')
  assert(liveRow.threshold)
  assert.equal(calls.length, 0)
  add('assistant/message', { message: { content: [{ type: 'text', text: '新进度' }] } })
  await assert.rejects(
    delivery.control(liveRow.ref, 'stop', () => true, undefined, undefined, liveRow.repeatStart),
    /重复/,
  )
  assert.equal(calls.length, 0)
})

test('中断后只能对已核实的原轮继续，不能对换轮后的会话补发', async () => {
  const { agent, add, begin, delivery } = live()
  const { ref } = await delivery.live('s')
  agent.whenIdle = async () => {}
  add('turn/end', { reason: { kind: 'aborted' } })
  agent.status = 'idle'
  const valid = await delivery.afterStop(ref)
  assert(valid())
  begin('b')
  assert(!valid())
  await assert.rejects(delivery.afterStop(ref), /新输入|变化/)
})

test('原生定时触发的普通轮次支持补充与中断', async () => {
  const { agent, add, delivery, calls } = live()
  add('turn/end')
  add('turn/start')
  add('user/message', {
    id: 'change',
    source: { kind: 'schedule' },
    content: [
      { type: 'text', text: '[SCHEDULE CHANGE]\nA scheduled task involving this session was changed.' },
    ],
  })
  assert.equal(await delivery.live('s'), undefined)
  add('user/message', {
    id: 'timed',
    source: { kind: 'schedule' },
    content: [{ type: 'text', text: '[SCHEDULE REMINDER]\nThis is a scheduled message from the user' }],
  })
  const ref = (await delivery.live('s', 'timed'))?.ref
  assert.equal(ref?.inputId, 'timed')
  agent.steer = (msg) => calls.push(msg.content.at(-1).text)
  await delivery.control(ref, 'append', () => true, 'main', '补充目录')
  await delivery.control(ref, 'stop', () => true)
  assert.deepEqual(calls, ['补充目录', { sessionId: 's' }])
})

test('定时任务同轮另有指令时不自动选目标，用户文字不能冒充计划通知', async () => {
  for (const [kind, text] of [
    ['schedule', '[SCHEDULE REMINDER]\nAnother task'],
    ['user', '[SCHEDULE CHANGE]\nAnother task'],
  ]) {
    const { add, delivery } = live()
    add('turn/end')
    add('turn/start')
    add('user/message', { id: 'timed', source: { kind: 'schedule' } })
    add('user/message', { id: 'other', source: { kind }, content: [{ type: 'text', text }] })
    assert.equal(await delivery.live('s', 'timed'), undefined)
  }
})

test('聊天暂停只在原轮已中断且未换轮时回报已停止', async () => {
  for (const mode of ['aborted', 'completed', 'next', 'queued']) {
    const { agent, add, begin, delivery, calls } = live()
    const { ref } = await delivery.live('s')
    agent.whenIdle = async () => {
      add('turn/end', { reason: { kind: mode === 'completed' ? 'completed' : 'aborted' } })
      agent.status = 'idle'
      if (mode === 'next') begin('b')
      if (mode === 'queued') agent.inbox.nextTurn.push({})
    }
    const res = await delivery.control(ref, 'stop', () => true, 'main')
    assert.equal(res.state, mode === 'aborted' ? 'stopped' : 'requested', mode)
    assert.equal(calls.length, 1)
  }
})
