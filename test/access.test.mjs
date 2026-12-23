import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../src/tools.ts'

test('A3 非所有者和转发消息不能唤醒私人助理读取资料', async () => {
  let preStep
  const ctx = {
    gwAssistant: {
      assistant: {
        context() {
          throw Error('不应进入记忆读取')
        },
      },
    },
    tools: { guard() {}, register() {} },
    agentPresets: { presetForSession: () => 'gw-assistant' },
    on(event, fn) {
      if (event === 'agent/pre-step') preStep = fn
    },
  }
  apply(ctx)
  for (const source of [
    { kind: 'user', principal: { kind: 'guest' } },
    { kind: 'retry', principal: { kind: 'guest' } },
    { kind: 'agent-message' },
  ]) {
    const payload = {
      agent: { session: {} },
      messages: [{ source, content: [] }],
      signal: new AbortController().signal,
    }
    const decision = await preStep(payload, async () => ({ kind: 'enter', messages: [] }))
    assert.equal(decision.kind, 'reject')
  }
})
