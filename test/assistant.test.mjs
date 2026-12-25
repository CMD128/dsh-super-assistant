import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Delivery } from '../src/delivery.ts'
import { Assistant } from '../src/assistant.ts'

const directory = {
  workspaces: [
    { id: 'w1', name: '项目甲' },
    { id: 'w2', name: '私人' },
  ],
  sessions: [
    { id: 'main', workspaceId: 'w2', title: '我的助理', assistant: true, busy: false },
    { id: 'a', workspaceId: 'w1', title: '测试', assistant: false, busy: false },
    { id: 'b', workspaceId: 'w2', title: '私聊', assistant: false, busy: false },
  ],
}
const settings = {
  reportMode: 'card',
  main: 'main',
  sources: [],
  workspaces: [{ id: 'w1', deliver: true, read: true }],
}
function setup(saved) {
  const rows = new Map()
  if (saved) rows.set('config', { kind: 'config', settings: saved, revision: 1 })
  const store = {
    delete: async (k) => rows.delete(k),
    get: (k) => rows.get(k),
    put: async (k, v) => {
      rows.set(k, v)
    },
    entries: () => rows.entries(),
  }
  const transport = {
    workspacePath: (id) => '/projects/' + id,
    workspaceExists: (id) => directory.workspaces.some((w) => w.id === id),
    postResult: async () => {},
    presets: async () => [],
    contains: (workspaceId, id) =>
      directory.sessions.some((s) => s.workspaceId === workspaceId && s.id === id),
    list: async () => directory,
    inspect: async () => ({ status: 'review', detail: '未找到' }),
  }
  return { rows, transport, open: (memory, generate) => new Assistant(store, transport, memory, generate) }
}

test('A1 主会话和授权随宿主保留，冲突编辑不覆盖', async () => {
  const { open } = setup()
  const app = open()
  assert.equal((await app.snapshot()).settings.main, '')
  await app.save({ settings, revision: 0 })
  const again = open()
  assert.deepEqual((await again.snapshot()).settings, settings)
  await assert.rejects(again.save({ settings, revision: 0 }), /刷新/)
})

test('A3/A4 查询只显示获准目标，单次消息经核对后投递，不能重复确认或混入记忆', async () => {
  const { open, transport } = setup()
  const app = open(),
    sent = []
  transport.send = async ({ message }) => {
    sent.push(message)
    return { sessionId: 'a', messageId: 'm' }
  }
  await app.save({ settings, revision: 0 })
  assert.deepEqual(
    (await app.directory()).sessions.map((s) => s.id),
    ['a'],
  )
  await assert.rejects(
    app.propose('main', { kind: 'message', workspaceId: 'w1', sessionId: 'b', body: '私聊' }),
  )
  const { id } = await app.propose('main', {
    kind: 'message',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '还差什么？',
  })
  assert.equal(sent.length, 0)
  const result = await app.submit(id)
  assert.deepEqual(sent, ['还差什么？'])
  assert.equal(result.tasks.length, 0)
  await assert.rejects(app.submit(id))
  const another = await app.propose('main', {
    kind: 'message',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '再问',
  })
  await app.save({ settings: { ...settings, workspaces: [] }, revision: 1 })
  await assert.rejects(app.submit(another.id))
  assert.equal(sent.length, 1)
})

test('A5/A6 跨重启核对同一任务的证据，投递不算完成，撤权后隐藏原进度', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  let deliveries = 0
  transport.send = async ({ beforeSend }) => {
    const ref = { sessionId: 'a', messageId: 'input' }
    await beforeSend(ref)
    deliveries++
    return ref
  }
  let current = { status: 'delivered', detail: '已收件' }
  transport.inspect = async (s, m) => {
    assert.deepEqual([s, m], ['a', 'input'])
    return current
  }
  const { id } = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '补测试',
  })
  const submitted = await app.submit(id)
  assert.equal(submitted.tasks[0].status, 'delivered')
  const fresh = open()
  current = { status: 'completed', detail: '4 项测试通过' }
  assert.equal((await fresh.tasks())[0].detail, current.detail)
  assert.equal(deliveries, 1)
  await fresh.save({ settings: { ...settings, workspaces: [] }, revision: 1 })
  assert.deepEqual(await fresh.tasks(), [])
})

import { Memory } from '../src/memory.ts'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
test('A2/A3 仅确认后写入和删除，撤销资料集后不再自动召回', async (t) => {
  const path = mkdtempSync(join(tmpdir(), 'gw-test-'))
  const memory = new Memory(':memory:')
  t.after(() => {
    memory.close()
    rmSync(path, { force: true, recursive: true })
  })
  const { open, transport } = setup()
  const app = open(memory)
  await app.save({ revision: 0, settings: { ...settings, sources: [{ id: '笔记', path, writable: true }] } })
  const draft = await app.propose('main', {
    kind: 'write',
    source: '笔记',
    title: '界面',
    body: '项目甲使用中文',
  })
  assert.equal(app.search('项目甲').length, 0)
  await app.submit(draft.id)
  const note = app.search('项目甲')[0]
  assert.match(app.context('项目甲'), /中文/)
  assert.equal(JSON.parse(app.context('项目甲')).notes[0].citation, '笔记《界面》')
  assert.doesNotMatch(app.context('项目甲'), /gw-assistant\//)
  const deletion = await app.propose('main', { kind: 'forget', noteId: note.id })
  await app.submit(deletion.id)
  assert.equal(app.context('项目甲').includes('中文'), false)
  await app.save({ settings, revision: 1 })
  assert.throws(() => app.read(note.id))
})

test('A3/A6 收回权限时挂起的状态查询也不得返回原内容', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'running', detail: '正在执行' })
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  const pending = Promise.withResolvers()
  transport.inspect = () => pending.promise
  const query = app.tasks()
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  pending.resolve({ status: 'completed', detail: '旧授权的内容' })
  assert.deepEqual(await query, [])
})

test('A4 繁忙时保留草稿，并发确认不能重复投递', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  const { id } = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '补测试',
  })
  transport.send = async () => {
    throw Error('目标会话忙')
  }
  await assert.rejects(app.submit(id), /忙/)
  assert.equal((await app.snapshot()).drafts[0].id, id)
  let count = 0
  transport.send = async ({ beforeSend }) => {
    await beforeSend({ sessionId: 'a', messageId: 'm' })
    count++
  }
  transport.inspect = async () => ({ status: 'delivered', detail: '排队' })
  const outcomes = await Promise.allSettled([app.submit(id), app.submit(id)])
  assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1)
  assert.equal(count, 1)
  assert.equal((await app.snapshot()).drafts.length, 0)
})

test('A4 目标在最后一次检查时变忙，撤回待发记录并保留原稿', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  const { id } = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '补测试',
  })
  transport.send = async ({ beforeSend }) => {
    await beforeSend({ sessionId: 'a', messageId: 'm' })
    throw Error('目标会话忙')
  }
  await assert.rejects(app.submit(id), /忙/)
  const snap = await app.snapshot()
  assert.equal(snap.tasks.length, 0)
  assert.equal(snap.drafts[0].id, id)
  assert.equal((await open().snapshot()).drafts[0].id, id)
})

test('A5 投递后回执丢失只核对，不重发', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  const { id } = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '补测试',
  })
  let sent = 0
  transport.send = async ({ beforeSend, onDispatch }) => {
    await beforeSend({ sessionId: 'a', messageId: 'm' })
    onDispatch()
    sent++
    throw Error('回执丢失')
  }
  await assert.rejects(app.submit(id), /丢失/)
  await assert.rejects(app.submit(id), /失效/)
  assert.deepEqual((await open().snapshot()).drafts, [])
  assert.equal((await open().tasks())[0].status, 'review')
  assert.equal(sent, 1)
})

test('A3 删除工作区登记后既不再读取会话，也不再返回已缓存的结果', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  let registered = true,
    inspected = 0
  transport.contains = (workspace, session) => registered && workspace === 'w1' && session === 'a'
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => {
    inspected++
    return { status: 'completed', detail: '私有结果' }
  }
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  assert.equal((await app.submit(id)).tasks[0].detail, '私有结果')
  registered = false
  assert.deepEqual(await app.tasks(), [])
  assert.equal(inspected, 1)
})

test('A4 同名工作区新建会话时，确认内容标明工作区 ID', async () => {
  const { open, transport } = setup()
  transport.list = async () => ({
    ...directory,
    workspaces: directory.workspaces.map((w) => ({ ...w, name: '同名项目' })),
  })
  const app = open()
  await app.save({
    settings: { ...settings, workspaces: [...settings.workspaces, { id: 'w2', deliver: true, read: true }] },
    revision: 0,
  })
  for (const workspaceId of ['w1', 'w2']) {
    const { target } = await app.propose('main', { kind: 'task', workspaceId, sessionId: '', body: '检查' })
    assert.ok(target.includes(workspaceId))
  }
})

test('A4 同一交办改为新会话后旧稿失效，已派任务不能再发给同目录的另一会话', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  const order = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '编写并测试计算器' }
  const old = await app.propose('main', order)
  const next = await app.propose('main', {
    ...order,
    sessionId: '',
    replaceId: old.id,
    body: '改到新会话编写计算器',
  })
  assert.deepEqual(
    (await app.snapshot()).drafts.map((d) => d.id),
    [next.id],
  )
  await assert.rejects(app.submit(old.id), /失效/)
  let sent = 0
  transport.contains = () => true
  transport.send = async ({ beforeSend }) => {
    await beforeSend({ sessionId: 'b', messageId: 'm' })
    sent++
  }
  transport.inspect = async () => ({ status: 'running', detail: '执行中' })
  await app.submit(next.id)
  const again = await app.propose('main', order)
  await assert.rejects(app.submit(again.id), /工作区/)
  assert.equal(sent, 1)
})

test('A4 其他普通会话运行时禁止并发交办，新会话不落地。从待核对中手动结束跟踪后才可再交办', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  let sent = 0
  transport.send = async ({ beforeSend }) => {
    await beforeSend({ sessionId: 'a', messageId: 'm' })
    sent++
  }
  const task = { kind: 'task', workspaceId: 'w1', sessionId: '', body: '计算器' }
  const first = await app.propose('main', task)
  transport.list = async () => ({
    ...directory,
    sessions: directory.sessions.map((s) => ({ ...s, busy: true })),
  })
  await assert.rejects(app.submit(first.id), /忙/)
  assert.equal(sent, 0)
  transport.list = async () => directory
  await app.submit(first.id)
  const second = await app.propose('main', { ...task, body: '另一项工作' })
  await assert.rejects(app.submit(second.id), /待核对/)
  await app.closeReview(first.id, app.reports('main')[0].receipt)
  await app.submit(second.id)
  assert.equal(sent, 2)
})

test('A3 旧授权不能读原话，按工作区显式开放后可追溯，搜索与总览不跨界，中途撤权丢弃结果', async () => {
  const old = {
    ...settings,
    workspaces: [
      { id: 'w1', deliver: true },
      { id: 'w2', deliver: false },
    ],
  }
  const { open, transport } = setup(old)
  const app = open()
  const seen = []
  const user = { role: 'user', text: '对整机只读检查', time: 111, seq: 3 }
  transport.history = async (id) => {
    seen.push(id)
    return { messages: [user], nextBefore: null }
  }
  transport.status = async (id) => {
    seen.push(id)
    return { instructions: [user], running: true }
  }
  await assert.rejects(app.session('a', 'status'), /阅读/)
  assert.equal(seen.length, 0)
  const grants = {
    ...settings,
    workspaces: [
      { id: 'w1', read: true, deliver: false },
      { id: 'w2', deliver: false },
    ],
  }
  await app.save({ settings: grants, revision: 1 })
  assert.equal((await app.session('a', 'history')).messages[0].text, user.text)
  await assert.rejects(app.session('b', 'history'), /阅读/)
  const found = await app.findSessions('只读')
  assert.equal(found.hits[0].id, 'a')
  assert.equal(found.hits[0].messages[0].seq, 3)
  const overview = await app.overview()
  assert.equal(overview.sessions.find((s) => s.id === 'a').status.instructions[0].text, user.text)
  assert.equal(overview.sessions.find((s) => s.id === 'b').status, undefined)
  assert.ok(seen.every((id) => id === 'a'))
  const called = Promise.withResolvers(),
    pending = Promise.withResolvers()
  transport.status = () => {
    called.resolve()
    return pending.promise
  }
  const op = app.session('a', 'status')
  await called.promise
  await app.save({ settings: { ...settings, workspaces: [] }, revision: 2 })
  pending.resolve({ instructions: [user] })
  await assert.rejects(op, /权限/)
})

test('A2 助理模式只直接记住本轮本人普通偏好，删除、敏感和无关内容仍需核对', async (t) => {
  const path = mkdtempSync(join(tmpdir(), 'gw-test-'))
  const memory = new Memory(':memory:')
  t.after(() => {
    memory.close()
    rmSync(path, { recursive: true })
  })
  const { open } = setup()
  const app = open(memory)
  await app.save({
    revision: 0,
    settings: { ...settings, mode: 'assistant', sources: [{ id: '笔记', path, writable: true }] },
  })
  const write = { kind: 'write', source: '笔记', title: '偏好', body: '我喜欢简洁的中文回答' }
  const first = await app.propose('main', write, { text: '记住，我喜欢简洁的中文回答' })
  assert.equal(first.executed, true)
  const [note] = app.search('中文')
  const corrected = { ...write, body: '我更喜欢详细的中文回答', noteId: note.id }
  assert.equal(
    (await app.propose('main', corrected, { text: '更正偏好，我更喜欢详细的中文回答' })).executed,
    true,
  )
  assert.equal(app.search('简洁').length, 0)
  const secret = { ...write, body: '密码是虚构的' }
  for (const [args, text] of [
    [secret, '记住密码是虚构的'],
    [write, '请先起草，不要保存'],
    [write, '记住天气不错'],
    [{ kind: 'forget', noteId: note.id }, '删除旧偏好'],
  ]) {
    assert.ok(!(await app.propose('main', args, { text })).executed)
  }
  assert.equal(app.search('密码').length, 0)
  assert.equal(app.search('详细').length, 1)
})

test('无限制模式仍须确认敏感记忆的写入、更正及笔记删除', async (t) => {
  const path = mkdtempSync(join(tmpdir(), 'gw-memory-'))
  const memory = new Memory(':memory:')
  t.after(() => {
    memory.close()
    rmSync(path, { recursive: true })
  })
  const { open } = setup({
    ...settings,
    mode: 'unrestricted',
    sources: [{ id: '笔记', path, writable: true }],
  })
  const app = open(memory)
  const write = { kind: 'write', source: '笔记', title: '偏好', body: '使用中文' }
  assert.equal((await app.propose('main', write, { text: '记一下，用中文' })).state, 'saved')
  const [note] = app.search('中文')
  for (const request of [
    { ...write, body: '密码是虚构的' },
    { ...write, noteId: note.id, body: '密钥是虚构的' },
    { kind: 'forget', noteId: note.id },
  ]) {
    const result = await app.propose('main', request, { text: request.body ?? '删除这项偏好' })
    assert.equal(result.state, 'pending_confirmation')
    assert.equal(result.executed, false)
  }
  assert.equal(app.read(note.id).text, '使用中文')
  assert.deepEqual(app.search('虚构'), [])
})

test('A4 用户原话可直接交办及发送，模糊目标、改写、重复调用不能自动投递', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ revision: 0, settings: { ...settings, mode: 'assistant' } })
  const sends = []
  transport.send = async ({ message, onDispatch, beforeSend }) => {
    await beforeSend({ sessionId: 'a', messageId: 'm' })
    onDispatch()
    sends.push(message)
  }
  transport.inspect = async () => ({ status: 'completed', detail: '11 项测试通过' })
  const order = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '编写并测试计算器' }
  const turn = { text: '让项目甲的普通会话编写并测试计算器，持续跟踪' }
  assert.equal((await app.propose('main', order, turn)).executed, true)
  await assert.rejects(app.propose('main', order, turn), /已执行/)
  const send = { ...order, kind: 'message', body: '现在进度怎么样' }
  assert.equal((await app.propose('main', send, { text: '帮我问一下项目甲，现在进度怎么样' })).executed, true)
  await app.propose('main', { ...send, body: '额外的私人内容' }, { text: '问一下项目甲，现在进度怎么样' })
  transport.list = async () => ({
    ...directory,
    sessions: [...directory.sessions, { ...directory.sessions[1], id: 'c' }],
  })
  const ambiguity = await app.propose('main', order, { text: turn.text })
  assert.match(ambiguity.notice, /澄清/)
  assert.equal(sends.length, 2)
  assert.equal((await app.snapshot()).drafts.length, 1)
})

test('A4 明确指定只读工作区时不能自动发给另一个允许交办的项目', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({
    revision: 0,
    settings: {
      ...settings,
      mode: 'assistant',
      workspaces: [...settings.workspaces, { id: 'w2', deliver: false, read: true }],
    },
  })
  let sent = 0
  transport.send = async () => {
    sent++
  }
  await app.propose(
    'main',
    { kind: 'message', workspaceId: 'w1', sessionId: 'a', body: '进展如何' },
    { text: '问一下私人工作区，进展如何' },
  )
  assert.equal(sent, 0)
})

test('A3 改为不开放后不再提供以前交办的结果正文', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'input' })
  transport.inspect = async () => ({ status: 'completed', detail: '内部结果' })
  const draft = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '内部需求',
  })
  await app.submit(draft.id)
  const after = await app.save({
    revision: 1,
    settings: { ...settings, workspaces: [] },
  })
  assert.deepEqual(after.tasks, [])
  assert.deepEqual(await app.tasks(), [])
})

test('A4 同时请求两个不同会话时，投递中的工作区不能再新建第二个执行者', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings, revision: 0 })
  const order = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '补测试' }
  const a = await app.propose('main', order)
  const b = await app.propose('main', { ...order, sessionId: '', body: '写测试' })
  let calls = 0
  const started = Promise.withResolvers(),
    release = Promise.withResolvers()
  transport.send = async ({ beforeSend }) => {
    calls++
    started.resolve()
    await release.promise
    await beforeSend({ sessionId: 'a', messageId: 'input' })
  }
  const one = app.submit(a.id)
  await started.promise
  await assert.rejects(app.submit(b.id), /正在投递/)
  release.resolve()
  await one
  assert.equal(calls, 1)
  assert.equal((await app.snapshot()).drafts.length, 0)
})

test('A4 在已有工作区创建项目会话可直接投递，问句和未匹配的工作区不自动投递', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ settings: { ...settings, mode: 'assistant' }, revision: 0 })
  const sent = []
  transport.send = async (request) => {
    sent.push(request)
    request.onDispatch()
  }
  const action = { kind: 'message', workspaceId: 'w1', sessionId: '', body: '分析需求' }
  for (const text of [
    '创建项目会话到项目甲，分析需求？',
    '新建会话到项目乙，分析需求',
    '请在项目甲打开会话，分析需求',
  ]) {
    assert(!(await app.propose('main', action, { text })).executed)
  }
  for (const text of ['创建项目会话到项目甲，分析需求', '请在项目甲开个会话，分析需求']) {
    assert((await app.propose('main', action, { text })).executed)
  }
  assert.equal(sent.length, 2)
})

test('B5 单次发信保留回复动作，有被截断的后续要求则留草稿', async () => {
  const { open, transport } = setup()
  const app = open(),
    sent = []
  await app.save({ revision: 0, settings: { ...settings, mode: 'assistant' } })
  transport.send = async (req) => {
    req.onDispatch()
    sent.push(req.message)
    return { sessionId: 'a', messageId: 'm' }
  }
  const action = { kind: 'message', workspaceId: 'w1', sessionId: 'a', body: '已收到首屏要求' }
  const send = (text) => app.propose('main', action, { text })
  const result = await send('发给项目甲的会话 a，只回复已收到首屏要求。这是一次消息。')
  assert.deepEqual(sent, ['只回复已收到首屏要求'])
  assert.equal(result.state, 'sent')
  assert.equal(result.messageId, 'm')
  assert.equal(result.id, undefined)
  assert.equal(
    (await send('发给项目甲的会话 a，只回复已收到首屏要求，但要带日期。')).state,
    'pending_confirmation',
  )
  assert.equal(
    (await send('发给项目甲的会话 a，只回复已收到首屏要求及验收条件。')).state,
    'pending_confirmation',
  )
  assert.equal(sent.length, 1)
})

test('C6 新会话直接交办只返回真实任务和收件编号', async () => {
  const { open, transport } = setup()
  const app = open()
  await app.save({ revision: 0, settings: { ...settings, mode: 'assistant' } })
  transport.send = async (req) => {
    const ref = { sessionId: 'a', messageId: 'm' }
    await req.beforeSend(ref)
    req.onDispatch()
    return ref
  }
  const body = '在项目根目录创建 CHECK.md，正文只写 BLUE17，完成后回复文件名并持续跟踪。'
  const receipt = await app.propose(
    'main',
    { kind: 'task', workspaceId: 'w1', sessionId: '', body },
    { text: '请在项目甲开个会话，' + body },
  )
  assert.equal(receipt.state, 'tracking')
  assert.equal(receipt.taskId, (await app.tasks())[0].id)
  assert.equal(receipt.sessionId, 'a')
  assert.equal(receipt.messageId, 'm')
  assert(!('id' in receipt || 'draftId' in receipt))
})

test('工作台自动收起已完成，手动隐藏和恢复跨重启保留，未结与撤权任务不可隐藏', async () => {
  const { open, transport } = setup(),
    app = open()
  await app.save({ settings, revision: 0 })
  transport.send = async (req) => {
    const ref = { sessionId: 'a', messageId: 'id' }
    await req.beforeSend(ref)
    req.onDispatch()
    return ref
  }
  const { id } = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '计算器',
  })
  await app.submit(id)
  await assert.rejects(app.setHidden({ taskId: id, hidden: true }), /已结束/)
  transport.inspect = async () => ({ status: 'completed', detail: '11 项测试通过' })
  const task = (await app.snapshot()).tasks[0]
  assert.equal(task.hideAt, task.updatedAt + 3600000)
  const hide = await app.setHidden({ taskId: id, hidden: true })
  assert.equal(hide.tasks[0].hideAt, 0)
  assert.equal(hide.revision, 1)
  assert.equal((await open().snapshot()).tasks[0].hideAt, 0)
  assert.equal((await open().tasks())[0].status, 'completed')
  await app.setHidden({ taskId: id, hidden: false })
  const visible = (await open().snapshot()).tasks[0]
  assert.equal(visible.hideAt, undefined)
  assert.equal(visible.updatedAt, task.updatedAt)
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  await assert.rejects(app.setHidden({ taskId: id, hidden: true }), /已结束/)
})

test('助理简介与原话分开，任务完成时用最新回执，简介不会转发', async () => {
  const { open, transport } = setup(),
    app = open()
  await app.save({ settings, revision: 0 })
  transport.send = async (req) => {
    assert(!req.message.includes('新增算术模块'))
    const ref = { sessionId: 'a', messageId: 'm' }
    await req.beforeSend(ref)
    req.onDispatch()
    return ref
  }
  const { id } = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '实现加法和减法',
    brief: '新增算术模块',
  })
  transport.inspect = async () => ({ status: 'running', detail: '目标会话正在处理' })
  assert.equal((await app.submit(id)).tasks[0].summary, '新增算术模块')
  transport.inspect = async () => ({
    status: 'completed',
    detail: '**完成**，11 项测试通过。\n[计算器](foo.py)',
  })
  assert.equal((await open().snapshot()).tasks[0].summary, '完成，11 项测试通过。')
})

test('删除已授权工作区后可以保存其他设置，保留现有工作区权限', async () => {
  const { open, transport } = setup()
  const app = open()
  const keep = { id: 'w2', read: true, deliver: false }
  await app.save({ settings: { ...settings, workspaces: [...settings.workspaces, keep] }, revision: 0 })
  transport.list = async () => ({
    workspaces: directory.workspaces.filter((w) => w.id !== 'w1'),
    sessions: directory.sessions.filter((s) => s.workspaceId !== 'w1'),
  })
  const view = await app.snapshot()
  await app.save({ revision: view.revision, settings: { ...view.settings, autoHide: 'day' } })
  assert.deepEqual((await open().snapshot()).settings, { ...settings, workspaces: [keep], autoHide: 'day' })
})

test('拒绝为不存在的新工作区授权，保存失败不修改原设置', async () => {
  const app = setup().open()
  await app.save({ settings, revision: 0 })
  await assert.rejects(
    app.save({
      revision: 1,
      settings: { ...settings, workspaces: [{ id: 'unknown', deliver: true }] },
    }),
    /工作区不存在/,
  )
  assert.deepEqual((await app.snapshot()).settings, settings)
})

test('设置接口只允许新授权为阅读或管理，取消授权后不能写回旧组合', async () => {
  const app = setup().open()
  const apply = (revision, workspaces) => app.save({ revision, settings: { ...settings, workspaces } })
  for (const deliver of [true, false]) {
    await assert.rejects(apply(0, [{ id: 'w1', deliver, read: false }]), /工作区权限/)
  }
  await apply(0, [{ id: 'w1', deliver: false, read: true }])
  await assert.rejects(
    app.propose('main', {
      kind: 'message',
      workspaceId: 'w1',
      sessionId: 'a',
      body: '进度如何',
    }),
    /没有交办权限/,
  )
  await apply(1, [{ id: 'w1', deliver: true, read: true }])
  assert.equal((await app.directory()).workspaces[0].deliver, true)
  await apply(2, [])
  assert.deepEqual((await app.directory()).sessions, [])
  await assert.rejects(apply(3, [{ id: 'w1', deliver: true }]), /工作区权限/)
})

test('保留旧授权时不能把仅状态改为交办，或把已迁移的授权改回旧组合', async () => {
  const status = { id: 'w1', deliver: false }
  const legacy = { ...settings, workspaces: [status] }
  const app = setup(legacy).open()
  const change = (revision, grant) => app.save({ revision, settings: { ...settings, workspaces: [grant] } })
  await assert.rejects(change(1, { ...status, deliver: true }), /工作区权限/)
  assert.deepEqual((await app.snapshot()).settings, legacy)
  await change(1, { ...status, read: true })
  await assert.rejects(change(2, status), /工作区权限/)
})

test('旧版新项目未开放阅读时暂停创建，已有工作区权限不变', async () => {
  const projects = { root: '/unused', preset: 'standard', read: false }
  const app = setup({ ...settings, projects }).open()
  await assert.rejects(app.propose('main', { kind: 'project', projectName: '新项目' }), /启用新建项目/)
  assert.equal((await app.directory(true)).projectPresets, undefined)
  assert.deepEqual((await app.snapshot()).settings.workspaces, settings.workspaces)
})

test('关注项目和会话跨重启保留，复用进度，不提升旧授权，撤权清理', async () => {
  const { open, transport } = setup(settings)
  let reads = 0
  transport.status = async () => {
    reads++
    return { pending: [], instructions: [{ text: '整理笔记' }], running: true }
  }
  const app = open()
  const target = { workspaceId: 'w1', pinned: true }
  await assert.rejects(app.pin({ ...target, workspaceId: 'w2' }), /不可见/)
  await assert.rejects(app.pin({ ...target, sessionId: 'b' }), /会话/)
  await app.pin(target)
  await app.pin(target)
  await app.pin({ ...target, sessionId: 'a' })
  const again = open()
  const feed = await again.monitor()
  assert.deepEqual(
    feed.focus.map((p) => p.goal),
    ['整理笔记'],
  )
  assert.equal(feed.focus[0].combined, true)
  assert.equal(reads, 1)
  const legacy = setup({ ...settings, workspaces: [{ id: 'w1', deliver: false }] })
  legacy.transport.status = transport.status
  const old = legacy.open()
  await old.pin(target)
  assert.equal((await old.monitor()).focus[0].goal, undefined)
  assert.equal(reads, 1)
  await again.pin({ ...target, pinned: false })
  assert.equal((await again.monitor()).focus.length, 1)
  await again.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  assert.deepEqual((await again.snapshot()).pins, [])
  assert.deepEqual((await again.monitor()).focus, [])
})

test('读取关注进展期间撤销授权，禁止返回旧内容', async () => {
  const { open, transport } = setup(settings)
  const app = open()
  await app.pin({ workspaceId: 'w1', pinned: true })
  transport.status = async () => {
    await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
    return { pending: [], instructions: [{ text: '旧内容' }] }
  }
  await assert.rejects(app.monitor(), /权限已变化/)
})

test('大量普通会话只取工作区最活跃项和明确关注项，旧回复不冒充本轮进展', async () => {
  const { open, transport } = setup(settings)
  const app = open()
  const sessions = Array.from({ length: 741 }, (_, index) => ({
    ...directory.sessions[1],
    id: 's' + index,
    busy: index === 3,
    updatedAt: index,
  }))
  transport.list = async () => ({ ...directory, sessions })
  transport.contains = (space, id) => sessions.some((s) => s.id === id && s.workspaceId === space)
  const reads = []
  transport.status = async (id) => {
    reads.push(id)
    return {
      pending: [],
      running: id === 's3',
      instructions: [{ text: '旧指令', seq: 1 }],
      lastRelay: { text: '新任务', seq: 3 },
      lastReply: { text: '旧回复', seq: 2 },
    }
  }
  await app.pin({ workspaceId: 'w1', pinned: true })
  await app.pin({ workspaceId: 'w1', sessionId: 's6', pinned: true })
  const { focus } = await app.monitor()
  assert.deepEqual(reads, ['s3', 's6'])
  assert.equal(focus[0].total, 741)
  assert.equal(focus[0].goal, '新任务')
  assert.equal(focus[0].update, undefined)
  sessions.splice(6, 1)
  assert.equal((await app.monitor()).focus.length, 1)
})

test('无限制模式允许助理选择授权会话、组织正文，仍拒绝未授权目标和重复发送', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const sent = []
  transport.send = async ({ message, onDispatch }) => {
    onDispatch()
    sent.push(message)
    return { sessionId: 'a', messageId: 'msg' }
  }
  const request = { kind: 'message', workspaceId: 'w1', sessionId: 'a', body: '请核对设备运行状态并说明依据' }
  const turn = { text: '查一下设备正常不，找合适的人问' }
  assert.equal((await app.propose('main', request, turn)).executed, true)
  await assert.rejects(app.propose('main', request, turn), /已执行/)
  await assert.rejects(
    app.propose('main', { ...request, workspaceId: 'w2', sessionId: 'b' }, { text: '问一下' }),
    /交办权限/,
  )
  for (const text of [
    '',
    '先不要发送',
    '不要交办',
    '别记下来',
    '仅咨询方案',
    '只起草一份草稿',
    '你会怎么干？发给哪个会话？',
  ]) {
    assert.equal((await app.propose('main', request, { text })).executed, false)
  }
  assert.deepEqual(sent, [request.body])
})

test('无限制模式的只读交办可询问部署现状并禁止部署、重启，原文完整送达一次', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const sent = []
  transport.send = async ({ message, beforeSend, onDispatch }) => {
    const ref = { sessionId: 'a', messageId: 'msg' }
    await beforeSend(ref)
    onDispatch()
    sent.push(message)
    return ref
  }
  const body =
    '请以只读方式核查项目进展并汇报：目前做到哪一步、剩余待办、哪些已经部署或未部署。只读：不要修改任何文件、不要提交、不要部署、不要重启服务。'
  const request = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body }
  const turn = { text: '另一个项目需要多大内存？让项目甲主会话只读确定项目进展' }
  const result = await app.propose('main', request, turn)
  assert.equal(result.state, 'tracking')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].split('\n')[0], body)
  await assert.rejects(app.propose('main', request, turn), /已执行/)
  assert.equal(sent.length, 1)
})

test('无限制模式直接发送保留了用户只读限制的消息，取消发送和遗漏限制都不能投递', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const sent = []
  transport.send = async ({ message, onDispatch }) => {
    onDispatch()
    sent.push(message)
    return { sessionId: 'a', messageId: 'read-only' }
  }
  const body = '只读核查部署状态，不要部署，不要重启服务。'
  const text = '让项目甲' + body
  const request = { kind: 'message', workspaceId: 'w1', sessionId: 'a', body }
  assert.equal((await app.propose('main', request, { text: text + '先别发。' })).executed, false)
  assert.equal((await app.propose('main', { ...request, body: '部署' }, { text })).executed, false)
  assert.equal((await app.propose('main', request, { text })).state, 'sent')
  assert.deepEqual(sent, [body])
})

test('无限制模式直接交办明确要求的部署，其他模式仍留草稿', async () => {
  const request = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '部署测试版并重启服务' }
  for (const mode of ['confirm', 'assistant', 'unrestricted']) {
    const { open, transport } = setup({ ...settings, mode })
    const app = open()
    const sent = []
    transport.send = async ({ message, beforeSend, onDispatch }) => {
      const ref = { sessionId: 'a', messageId: 'test-deploy' }
      await beforeSend(ref)
      onDispatch()
      sent.push(message.split('\n')[0])
      return ref
    }
    const turn = { text: '让项目甲的测试会话部署测试版并重启服务' }
    const result = await app.propose('main', request, turn)
    assert.equal(result.state, mode === 'unrestricted' ? 'tracking' : 'pending_confirmation')
    assert.deepEqual(sent, mode === 'unrestricted' ? [request.body] : [])
  }
})

test('只读说明不能抵消实际操作、敏感资料或用户明确要求的草稿', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  transport.send = async () => assert.fail('不得投递')
  const request = { kind: 'task', workspaceId: 'w1', sessionId: 'a' }
  for (const body of [
    '只读核查，不要部署，重启服务。',
    '只读核查，不要重启服务。然后部署。',
    '只读核查，不要部署旧版，部署新版。',
    '只读核查，不是不要部署。',
    '只读核查，哪些已部署，附上令牌。',
    '只读核查，不要部署。提供密码。',
  ]) {
    const result = await app.propose('main', { ...request, body }, { text: '让项目甲只读核查进展' })
    assert.equal(result.state, 'needs_clarification')
    assert.match(result.notice, /只读/)
  }
  assert.equal((await app.snapshot()).drafts.length, 0)
  for (const text of ['先确认再让项目甲部署', '先不要发送', '只起草草稿']) {
    const result = await app.propose('main', { ...request, body: '只读核查，不要部署。' }, { text })
    assert.equal(result.state, 'pending_confirmation')
  }
})

test('改派的正文违反只读限制时，保留尚未发送的原稿', async () => {
  const { open } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const request = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '只读核查进度' }
  const draft = await app.propose('main', request, { text: '先起草，只读核查进度' })
  const rejected = await app.propose(
    'main',
    { ...request, replaceId: draft.id, body: '重启服务' },
    {
      text: '改派这份只读核查任务',
    },
  )
  assert.equal(rejected.state, 'needs_clarification')
  assert.deepEqual(
    (await app.snapshot()).drafts.map((row) => row.id),
    [draft.id],
  )
})

test('无限制模式只追认同一会话上一轮的唯一原稿，不能改派或重发', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const sent = []
  transport.send = async ({ message, onDispatch }) => {
    onDispatch()
    sent.push(message)
    return { sessionId: 'a', messageId: 'msg' }
  }
  const previous = { text: '看看磁盘情况，你会怎么干？发给哪个会话？' }
  const draft = await app.propose(
    'main',
    { kind: 'message', workspaceId: 'w1', sessionId: 'a', body: '看看磁盘情况' },
    previous,
  )
  assert.equal(draft.executed, false)
  const turn = { text: '直接帮我问' }
  assert.equal(await app.followUp('main', { text: '还没想好' }, previous), undefined)
  assert.equal(await app.followUp('other', { text: turn.text }, previous), undefined)
  assert.equal(await app.followUp('main', { text: turn.text }, undefined), undefined)
  assert.equal(sent.length, 0)
  assert.equal((await app.followUp('main', turn, previous)).executed, true)
  assert.equal(await app.followUp('main', { text: turn.text }, previous), undefined)
  assert.deepEqual(sent, ['看看磁盘情况'])
})

test('无限制模式按本人明确追认发送含重启字样的原稿，不重复审批', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const sent = []
  transport.send = async ({ message, onDispatch }) => {
    onDispatch()
    sent.push(message)
    return { sessionId: 'a', messageId: 'm' }
  }
  const previous = { text: '先起草：重启设备' }
  const draft = await app.propose(
    'main',
    {
      kind: 'message',
      workspaceId: 'w1',
      sessionId: 'a',
      body: '重启设备',
    },
    previous,
  )
  assert.equal(draft.executed, false)
  assert.deepEqual(sent, [])
  assert.equal((await app.followUp('main', { text: '直接发' }, previous))?.executed, true)
  assert.deepEqual(sent, ['重启设备'])
})

test('无限制模式不追认改写或有多个候选的草稿，撤权后也不再投递', async () => {
  const config = { ...settings, mode: 'unrestricted' }
  const { open, transport } = setup(config)
  const app = open()
  let sends = 0
  transport.send = async () => {
    sends++
    throw Error('不应投递')
  }
  const proposal = { kind: 'message', workspaceId: 'w1', sessionId: 'a' }
  for (const body of ['重启设备', '请核查一遍']) {
    const turn = { text: '核查设备，你会怎么干？' }
    const draft = await app.propose('main', { ...proposal, body }, turn)
    assert.equal(draft.executed, false)
    assert.equal(turn.pendingDelivery, undefined)
    await app.dismiss(draft.id)
  }
  const previous = { text: '核查设备，你会怎么干？' }
  const draft = await app.propose('main', { ...proposal, body: '核查设备' }, previous)
  assert.equal(previous.pendingDelivery, draft.id)
  const other = await app.propose('main', { ...proposal, body: '核查网络' }, { text: '草稿，核查网络' })
  const confirm = () => app.followUp('main', { text: '直接帮我问' }, previous)
  assert.equal(await confirm(), undefined)
  await app.dismiss(other.id)
  await app.save({ settings: { ...config, workspaces: [] }, revision: 1 })
  assert.equal((await app.snapshot()).drafts.length, 0)
  assert.equal(await confirm(), undefined)
  assert.equal(sends, 0)
})

test('补充要求按执行模式处理，只有无限制模式直接追加部署指令，撤权后不能追加', async () => {
  const ref = { sessionId: 'a', start: 10, inputId: 'msg' }
  const previous = { targets: [ref] }
  const text = '补充要求：部署到模拟环境'
  for (const mode of ['confirm', 'assistant', 'unrestricted']) {
    const { open, transport } = setup({ ...settings, mode })
    const app = open()
    const received = []
    transport.control = async (target, action, allowed, caller, body) => {
      assert(allowed())
      received.push({ target, action, caller, body })
      return { state: 'queued' }
    }
    const result = await app.command('main', { text }, previous)
    if (mode !== 'unrestricted') {
      assert.equal(result.state, 'confirm')
      assert.deepEqual(received, [])
      continue
    }
    assert.equal(result.state, 'queued')
    assert.deepEqual(received, [{ target: ref, action: 'append', caller: 'main', body: '部署到模拟环境' }])
    await app.save({ settings: { ...settings, mode, workspaces: [] }, revision: 1 })
    await assert.rejects(app.command('main', { text }, previous), /管理权限/)
  }
})

test('手动停止仅限当前允许管理的普通会话，拒绝旧交办授权和已撤权', async () => {
  const { open, transport } = setup(settings)
  const app = open()
  const ref = { sessionId: 'a', start: 1, inputId: 'm' }
  transport.control = async (target, action, check) => {
    assert(check())
    return { state: 'requested' }
  }
  assert.equal((await app.control({ ref, action: 'stop' })).state, 'requested')
  await assert.rejects(app.control({ ref: { ...ref, sessionId: 'b' }, action: 'stop' }), /管理/)
  await app.save({
    settings: { ...settings, workspaces: [{ id: 'w1', read: true, deliver: false }] },
    revision: 1,
  })
  await assert.rejects(app.control({ ref, action: 'stop' }), /管理/)
})

test('回执归属原发起人，重启、隐藏和读旧回执不会丢失新中断通知', async () => {
  const { open, transport } = setup(settings)
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  let status = 'blocked'
  transport.inspect = async () => ({ status, detail: '等待输入' })
  const app = open()
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  const first = app.reports('main')[0]
  assert.equal(first.status, 'blocked')
  assert.deepEqual(app.reports('other'), [])
  status = 'cancelled'
  await app.tasks()
  await app.ack({ taskId: id, receipt: first.receipt })
  const again = open()
  const [last] = again.reports('main')
  assert.equal(last.status, 'cancelled')
  assert.equal(last.unread, true)
  assert.equal((await again.monitor()).tasks.length, 0)
  await again.ack({ taskId: id, receipt: last.receipt })
  assert.equal(again.reports('main')[0].unread, false)
  await again.save({ settings: { ...settings, workspaces: [] }, revision: 1 })
  assert.deepEqual(again.reports('main'), [])
})

test('上一轮唯一目标可用暂停一下吧，询问能力、多个目标和逐项确认不触发中断', async () => {
  const { open, transport } = setup({ ...settings, mode: 'assistant' })
  const app = open()
  let count = 0
  transport.control = async () => {
    count++
    return { state: 'requested' }
  }
  const ref = { sessionId: 'a', inputId: 'input', start: 11 }
  const prev = { text: '怎么这么久', targets: [ref] }
  const ask = (text, last = prev) => app.command('main', { text }, last)
  assert.equal(await ask('能暂停一下吗？'), undefined)
  assert.equal((await ask('暂停一下吧')).state, 'requested')
  assert.equal((await ask('暂停一下吧', { targets: [ref, { ...ref, sessionId: 'b' }] })).state, 'choose')
  await app.save({ settings: { ...settings, mode: 'confirm' }, revision: 1 })
  assert.equal((await ask('停一下')).state, 'confirm')
  assert.equal(count, 1)
})

test('自动中断只属于手动勾选的本次交办，重启后不继承，同一次仅请求一次', async () => {
  const { open, transport } = setup(settings)
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'running', detail: '执行中' })
  const ref = { sessionId: 'a', inputId: 'm', start: 20 }
  transport.live = async () => ({ ref, threshold: true, alert: true, repeatStart: 100, activity: '重复' })
  let count = 0
  transport.control = async (ref, action, check) => {
    assert(check())
    count++
  }
  const app = open()
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  await app.supervise()
  await app.control({ ref, action: 'arm' })
  await open().supervise()
  assert.equal(count, 0)
  await app.supervise()
  await app.supervise()
  assert.equal(count, 1)
})

test('新交办的 AI 总结需显式启用，每份生成一次，原始回执保留', async () => {
  const { open, transport } = setup({ ...settings, autoSummary: true })
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'completed', detail: '真实文字结论' })
  const calls = []
  const app = open(undefined, async (facts) => {
    calls.push(facts)
    return '摘要内容'
  })
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  await app.supervise()
  await app.supervise()
  assert.equal(calls.length, 1)
  assert.equal(app.reports('main')[0].ai, '摘要内容')
  assert.equal((await app.tasks())[0].detail, '真实文字结论')
})

test('AI 总结失败后不重复计费，原回执仍然可读', async () => {
  const { open, transport } = setup({ ...settings, autoSummary: true })
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'completed', detail: '5 项测试通过' })
  let count = 0
  const app = open(undefined, async () => {
    count++
    throw Error('模型不可用')
  })
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  await assert.rejects(app.supervise(), /模型不可用/)
  await app.supervise()
  assert.equal(count, 1)
  assert.equal(app.reports('main')[0].summary, '5 项测试通过')
})

import { apply as registerTools } from '../src/tools.ts'

async function controlFixture() {
  const { open, transport } = setup({
    ...settings,
    mode: 'unrestricted',
    workspaces: [...settings.workspaces, { id: 'w2', deliver: true, read: true }],
  })
  const actions = []
  const active = new Set(['a', 'b'])
  transport.history = async () => ({ messages: [], nextBefore: null })
  transport.send = async ({ beforeSend, sessionId }) =>
    beforeSend({ sessionId, messageId: sessionId === 'a' ? 'm' : 'other' })
  transport.inspect = async () => ({ status: 'running', detail: '执行中' })
  transport.status = async (id) => ({ running: active.has(id), instructions: [] })
  transport.live = async (id) =>
    active.has(id) ? { ref: { sessionId: id, start: 10, inputId: id === 'a' ? 'm' : 'other' } } : undefined
  transport.control = async (ref, action, check) => {
    assert(check())
    actions.push([action, ref.sessionId])
    return { state: 'requested' }
  }
  const app = open({ search: () => [] })
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  let preStep
  const agent = { session: { id: 'main' } }
  const tools = new Map()
  registerTools({
    gwAssistant: { assistant: app },
    tools: { guard() {}, register: (tool) => tools.set(tool.name, tool) },
    on(event, fn) {
      if (event === 'agent/pre-step') preStep = fn
    },
    agentPresets: { presetForSession: () => 'gw-assistant' },
  })
  const say = async (text) => {
    const messages = [{ source: { kind: 'user' }, content: [{ type: 'text', text }] }]
    const decision = await preStep({ messages, agent, signal: new AbortController().signal }, async () => ({
      kind: 'enter',
      messages,
    }))
    return decision.messages.at(-1).content[0].text
  }
  const query = (name, args = {}) => tools.get('assistant_' + name).execute(args, { agent })
  return { say, query, actions, active }
}

test('查项目 B 后短句只控制 B，不能误用唯一在途交办 A', async () => {
  const { say, query, actions } = await controlFixture()
  await say('查另一个项目')
  await query('project_overview', { workspaceId: 'w2' })
  await say('暂停一下吧')
  assert.deepEqual(actions, [['stop', 'b']])
})

test('按不同顺序查会话和交办，两个候选不能被覆盖，停止、汇报和插话均不执行', async () => {
  for (const order of [
    ['b', 'a'],
    ['a', 'b'],
  ]) {
    const { say, query, actions } = await controlFixture()
    for (const command of ['暂停一下吧', '让它先汇报', '补充要求：先等一下', '停下后让它总结一下']) {
      await say('看下两个会话')
      for (const key of order)
        await (key === 'a' ? query('tasks') : query('session_status', { sessionId: 'b' }))
      assert.match(await say(command), /无法确定唯一/)
      assert.deepEqual(actions, [])
    }
  }
})

test('跨查询去重，同一会话可汇报，空结果不回落到另一交办', async () => {
  const { say, query, actions, active } = await controlFixture()
  await say('看下 B')
  await Promise.all([
    query('session_status', { sessionId: 'b' }),
    query('project_overview', { workspaceId: 'w2' }),
  ])
  await say('让它先汇报')
  assert.deepEqual(actions, [['report', 'b']])
  active.delete('b')
  await say('再看看 B')
  await query('project_overview', { workspaceId: 'w2' })
  assert.match(await say('暂停一下吧'), /无法确定唯一/)
  assert.equal(actions.length, 1)
})

test('歧义时连续追问不能偷偷切回 A，明确点名 B 仍可操作', async () => {
  const { say, query, actions } = await controlFixture()
  await say('查运行进度')
  await query('project_overview')
  assert.match(await say('暂停一下吧'), /无法确定唯一/)
  assert.match(await say('让它先汇报'), /无法确定唯一/)
  await say('暂停「私聊」')
  assert.deepEqual(actions, [['stop', 'b']])
})

test('任务已有阻塞回执，临时读取失败不触发总结，恢复后只总结实际完成结果', async () => {
  const { open, transport } = setup({ ...settings, autoSummary: true })
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'blocked', detail: '等待审批' })
  const calls = []
  const app = open(undefined, async (facts) => {
    const [{ progress }] = JSON.parse(facts)
    calls.push(progress)
    return progress
  })
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  const blocked = app.reports('main')[0]
  transport.inspect = async () => {
    throw Error('暂时中断')
  }
  await app.supervise()
  assert.deepEqual(calls, [])
  assert.deepEqual(app.reports('main')[0], blocked)
  const [failedRead] = await app.tasks()
  assert.equal(failedRead.status, 'blocked')
  assert.match(failedRead.syncError, /无法读取/)
  transport.inspect = async () => ({ status: 'completed', detail: '10 项测试通过' })
  await Promise.all([app.supervise(), app.supervise()])
  assert.deepEqual(calls, ['10 项测试通过'])
  assert.equal(app.reports('main')[0].ai, '10 项测试通过')
})

test('只看目录、历史或搜索时不误停既有交办，按目录交办的新任务仍可控制', async () => {
  const { say, query, actions } = await controlFixture()
  for (const [tool, args] of [
    ['directory', {}],
    ['session_read', { sessionId: 'b' }],
    ['session_search', { query: '目标', sessionId: 'b' }],
  ]) {
    await say('查一下私聊记录')
    await query(tool, args)
    assert.match(await say('暂停一下吧'), /无法确定唯一/)
  }
  assert.deepEqual(actions, [])
  await say('请交办检查新任务')
  await query('directory')
  const sent = JSON.parse(
    await query('draft', { kind: 'task', workspaceId: 'w2', sessionId: 'b', body: '检查新任务' }),
  )
  assert(sent.taskId)
  await say('暂停一下吧')
  assert.deepEqual(actions, [['stop', 'b']])
})

test('无限制模式下明确交办的原文可包含执行限制，必须保留原文及外层限制', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const sent = []
  transport.send = async ({ message, beforeSend, onDispatch }) => {
    const ref = { sessionId: 'a', messageId: 'm' }
    await beforeSend(ref)
    onDispatch()
    sent.push(message)
    return ref
  }
  const body = '比较甲方案 3 个副本和乙方案 5 个副本，相差几个？用一句话说明结果和计算依据，不执行命令。'
  const request = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body }
  const text = '请交办给项目甲的「测试」会话并跟踪结果，只投递一次。任务原文是「' + body + '」'
  for (const [command, content] of [
    [text + '，先别发。', body],
    [text.replace('只投递一次', '先起草'), body],
    [text, body.replace('，不执行命令', '')],
    [text.replace(body, '不要公开密钥'), '公开密钥'],
    ['先不要交办。任务原文是「' + body + '」', body],
    [text.replace(body, '只读数据，不跑脚本。'), '只读数据。'],
  ]) {
    assert.equal(
      (await app.propose('main', { ...request, body: content }, { text: command })).executed,
      false,
    )
  }
  assert.deepEqual(sent, [])
  assert.equal((await app.propose('main', request, { text })).executed, true)
  assert.deepEqual(sent, [body])
})

test('回执在总结生成期间变更，旧摘要不可写回已关闭任务', async () => {
  const { open, transport } = setup({ ...settings, autoSummary: true })
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'review', detail: '待核对的文字结论' })
  const started = Promise.withResolvers()
  const result = Promise.withResolvers()
  const app = open(undefined, () => {
    started.resolve()
    return result.promise
  })
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  const job = app.supervise()
  await started.promise
  await app.closeReview(id, app.reports('main')[0].receipt)
  result.resolve('过时的摘要')
  await job
  const [report] = app.reports('main')
  assert.equal(report.status, 'closed')
  assert.equal(report.ai, undefined)
})

test('带文字结果的待核对回执已读即归档，可恢复且不占下一次交办', async () => {
  const { open, transport } = setup(settings)
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'review', answered: true, detail: '已给面板加上温度。' })
  const app = open()
  const propose = (body) => app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body })
  const { id } = await propose('加温度')
  await app.submit(id)
  const [report] = app.reports('main')
  await app.ack({ taskId: id, receipt: report.receipt })
  const again = open()
  assert.equal((await again.monitor()).tasks.length, 0)
  const [row] = (await again.snapshot()).tasks
  assert.equal(row.status, 'closed')
  assert.equal(row.hideAt, 0)
  assert.equal(row.detail, '已给面板加上温度。')
  await again.setHidden({ taskId: id, hidden: false })
  await again.ack({ taskId: id, receipt: report.receipt })
  assert.equal((await again.monitor()).tasks.length, 1)
  await app.submit((await propose('第二项')).id)
})
test('标记已读保留审批、失败和无法归属的回执', async () => {
  const { open, transport } = setup(settings)
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  let outcome = { status: 'blocked', detail: '等待审批' }
  transport.inspect = async () => outcome
  const app = open()
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  for (const status of ['blocked', 'review', 'failed']) {
    outcome = { status, detail: status }
    const [task] = await app.tasks()
    await app.ack({ taskId: id, receipt: task.receipt })
    assert.equal((await app.monitor()).tasks[0].status, status)
  }
})

test('旧版已读文字答复补入原助理一次，保留已读状态，未重新提醒', async () => {
  const { open, transport, rows } = setup(settings)
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  const detail = '请核对结果依据。已给面板加上温度。'
  transport.inspect = async () => ({ status: 'review', detail })
  const app = open()
  const { id } = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '加温度',
  })
  await app.submit(id)
  const { receipt } = rows.get(id)
  await app.ack({ taskId: id, receipt })
  assert.equal(rows.get(id).status, 'review')
  const calls = []
  transport.postResult = async (caller, key, seq, allowed) => {
    assert(allowed())
    calls.push([caller, key, seq])
  }
  transport.inspect = async () => ({ status: 'review', detail, answered: true })
  const next = open()
  await Promise.all([next.supervise(), next.supervise()])
  await open().supervise()
  const feed = await next.monitor()
  assert.deepEqual(calls, [['main', id, receipt]])
  assert.deepEqual(feed.tasks, [])
  assert.deepEqual(feed.reports, [])
  assert.equal(feed.messages[id].text, '已给面板加上温度。')
  assert.equal(feed.messages[id].hidden, true)
  assert.equal(feed.messages[id].unread, false)
  assert.deepEqual((await next.monitor(false, 'other')).messages, {})
})
test('旧回执不归档新结果，未读完成按设置保留，已读后归档，失败写入不重复追加', async () => {
  const { open, transport } = setup({ ...settings, autoHide: 'never' })
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  let status = 'blocked'
  transport.inspect = async () => ({ status, detail: status })
  let calls = 0
  transport.postResult = async () => {
    calls++
    throw Error('写入结果未确认')
  }
  const app = open()
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  const [first] = app.reports('main')
  status = 'completed'
  await assert.rejects(app.supervise(), /未确认/)
  await app.ack({ taskId: id, receipt: first.receipt })
  const feed = await app.monitor()
  assert.equal(feed.tasks.length, 1)
  assert.equal(feed.reports.length, 1)
  await app.ack({ taskId: id, receipt: feed.reports[0].receipt })
  await open().supervise()
  assert.equal(calls, 1)
  assert.deepEqual((await app.monitor()).tasks, [])
})

async function returnedTask(options = {}) {
  const { open, transport, rows } = setup({ ...settings, ...options })
  const app = open()
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  const answer = { status: 'review', answered: true, detail: '比对结束，两份文件需要确认。' }
  transport.inspect = async () => answer
  const { id } = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查' })
  await app.submit(id)
  return { app, transport, rows, answer, ref: { taskId: id, receipt: rows.get(id).receipt } }
}

test('联动：获取预设时撤权，旧请求不得把任务正文带回已撤权的快照', async () => {
  const { app, transport } = await returnedTask()
  const started = Promise.withResolvers(),
    release = Promise.withResolvers()
  transport.presets = async () => {
    started.resolve()
    return release.promise
  }
  const pending = app.snapshot()
  await started.promise
  transport.presets = async () => []
  await app.save({ settings: { ...settings, workspaces: [] }, revision: 1 })
  release.resolve([])
  const snapshot = await pending
  assert.deepEqual(snapshot.settings.workspaces, [])
  assert.equal(snapshot.tasks.length, 0)
})

test('联动：监视栏读取时另一端已读，同一响应内的待办、未读和聊天结果一致', async () => {
  const { app, transport, answer, ref } = await returnedTask()
  const started = Promise.withResolvers(),
    release = Promise.withResolvers()
  transport.inspect = async () => {
    started.resolve()
    return release.promise
  }
  const pending = app.monitor()
  await started.promise
  await app.ack(ref)
  release.resolve(answer)
  const feed = await pending
  assert.equal(feed.messages[ref.taskId].status, 'closed')
  assert.equal(feed.reports.length, 0)
  assert.equal(feed.tasks.length, 0)
})

test('联动：待核对卡片只能结束用户看过的回执版本', async () => {
  const { app, transport, answer, ref } = await returnedTask()
  transport.inspect = async () => ({ ...answer, detail: '核对出第三份文件' })
  await assert.rejects(app.closeReview(ref.taskId, ref.receipt), /已变化/)
  const [next] = app.reports('main')
  assert.equal(next.receipt, ref.receipt + 1)
  assert.equal(next.unread, true)
  assert.equal(next.status, 'review')
})

test('联动：抢先读完文字回执后原聊天仍收到结果，AI 总结不再占用监管', async () => {
  const { app, transport, ref } = await returnedTask({ autoSummary: true })
  let posts = 0
  transport.postResult = async () => {
    posts++
  }
  await app.ack(ref)
  await app.supervise()
  assert.equal(posts, 1)
  assert.equal(app.watching(), false)
})

test('联动：手动恢复自动隐藏的已完成任务后再点已读，保留手动选择', async () => {
  const { app, transport, ref } = await returnedTask({ autoHide: 'now' })
  transport.inspect = async () => ({ status: 'completed', detail: '12 项测试通过' })
  const [done] = await app.tasks()
  assert.equal((await app.monitor()).tasks.length, 0)
  await app.setHidden({ taskId: ref.taskId, hidden: false })
  await app.ack({ ...ref, receipt: done.receipt })
  const feed = await app.monitor()
  assert.equal(feed.tasks.length, 1)
  assert.equal(feed.messages[ref.taskId].hidden, false)
  assert.equal(feed.reports.length, 0)
})

test('联动：助理查任务和监视栏对自动隐藏、未读及手动恢复的判断一致', async () => {
  const { app, transport, ref } = await returnedTask({ autoHide: 'now' })
  transport.inspect = async () => ({ status: 'completed', detail: '12 项测试通过' })
  const [old] = await app.taskHistory()
  const monitor = await app.monitor()
  assert.equal(monitor.tasks.length, 0)
  assert.equal(old.hidden, true)
  assert.equal(old.unread, true)
  assert.equal(old.detail, '12 项测试通过')
  await app.setHidden({ taskId: ref.taskId, hidden: false })
  await app.ack({ ...ref, receipt: old.receipt })
  const [restored] = await app.taskHistory()
  assert.equal(restored.hidden, false)
  assert.equal(restored.unread, false)
  assert.equal((await app.monitor()).tasks.length, 1)
})

test('联动：另一端已撤权时，旧窗口未读条不能继续归档任务', async () => {
  const { app, ref } = await returnedTask()
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  await assert.rejects(app.ack(ref), /不可见/)
  await app.save({ revision: 2, settings })
  assert.equal(app.reports('main')[0].unread, true)
  assert.equal((await app.monitor()).tasks.length, 1)
})

const lesson = {
  kind: 'schedule',
  workspaceId: 'w1',
  sessionId: 'a',
  title: '每日拓展',
  when: '每天早上8点',
  body: '写一篇拓展文章，先查过往目录，文末出三道题。',
}
test('明确要求每天在原会话写文章时，登记原生定时任务，不立即投递', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const created = []
  transport.scheduler = () => ({
    catalog: async () => [],
    create: async (request, caller) => {
      created.push({ request, caller })
      return { id: 'timer', scheduledAt: '2030-01-01T00:00:00.000Z' }
    },
  })
  const app = open()
  const turn = { text: '在项目甲的测试会话设定时任务，每天早上8点：' + lesson.body }
  const result = await app.propose('main', lesson, turn)
  assert.equal(result.executed, true)
  assert.equal(result.scheduleId, 'timer')
  assert.equal(result.state, 'scheduled')
  assert.deepEqual(created, [
    {
      caller: 'main',
      request: {
        title: lesson.title,
        prompt: lesson.body,
        target: { kind: 'session', sessionId: 'a' },
        timing: {
          kind: 'daily',
          daily: { time: '08:00:00', time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone },
        },
      },
    },
  ])
  assert.equal((await app.snapshot()).tasks.length, 0)
  await assert.rejects(app.propose('main', lesson, turn), /本轮/)
})

test('咨询、时间缺失或与原话冲突、越权和助理目标都不能登记或遗留可执行草稿', async () => {
  const { open } = setup({
    ...settings,
    mode: 'unrestricted',
    workspaces: [...settings.workspaces, { id: 'w2', read: true, deliver: false }],
  })
  const app = open()
  for (const text of [
    '如果开个定时任务，每天写一篇文章，应该在哪个工作区？',
    '如果设定时任务，每天早上8点：' + lesson.body + '应该用哪个模式？',
    '先别设定时任务，每天早上8点：' + lesson.body,
    '在项目甲的测试会话设定时任务，每天早上8点半：' + lesson.body,
    '在项目甲的测试会话设定时任务，每天：' + lesson.body,
  ]) {
    const r = await app.propose('main', lesson, { text })
    assert.equal(r.state, 'needs_clarification')
    assert.equal(r.executed, false)
  }
  const turn = { text: '在项目甲的测试会话设定时任务，每天早上8点：' + lesson.body }
  await assert.rejects(app.propose('main', { ...lesson, workspaceId: 'w2', sessionId: 'b' }, turn), /权限/)
  await assert.rejects(app.propose('main', { ...lesson, sessionId: 'main' }, turn), /不可用/)
  assert.equal((await app.snapshot()).drafts.length, 0)
})

function schedules(mode = 'unrestricted') {
  const { open, transport, rows } = setup({ ...settings, mode })
  const list = []
  const host = {
    catalog: async () => structuredClone(list),
    create: async ({ timing, ...request }, actor) => {
      const entry = {
        id: 'timer-' + list.length,
        ...request,
        ...timing,
        ...timing[timing.kind],
        timeZone: timing[timing.kind]?.time_zone,
        status: 'active',
        updatedAt: '2026-12-23T10:00:00Z',
        scheduledAt: '2030-01-01T00:00:00Z',
        involvedSessionIds: [actor],
      }
      list.push(entry)
      return entry
    },
    edit: async ({ id, action, patch, expectedUpdatedAt }) => {
      const entry = list.find((s) => s.id === id)
      assert.equal(entry.updatedAt, expectedUpdatedAt)
      if (action === 'delete') {
        list.splice(list.indexOf(entry), 1)
        return { id, deleted: true }
      }
      if (patch.active !== undefined) entry.status = patch.active ? 'active' : 'paused'
      if (patch.timing) Object.assign(entry, patch.timing)
      if (patch.prompt) entry.prompt = patch.prompt
      return entry
    },
  }
  transport.scheduler = () => host
  return { app: open(), list, transport, open, rows }
}
const planTurn = (when = lesson.when) => ({
  text: '在项目甲的测试会话设定时任务，' + when + '：' + lesson.body,
})

test('逐项确认预览时间和正文，确认后只登记一次；丢弃和设置变更使草稿失效', async () => {
  const { app, list } = schedules('confirm')
  const req = { ...lesson, when: '每周一 08:30' }
  const proposal = () => app.propose('main', req, planTurn(req.when))
  const d = await proposal()
  assert.equal(d.executed, false)
  assert.equal(list.length, 0)
  assert.equal((await app.snapshot()).drafts[0].when, req.when)
  await app.submit(d.id)
  await assert.rejects(app.submit(d.id), /失效/)
  assert.equal(list.length, 1)
  assert.deepEqual(list[0].weekly.weekdays, [1])
  assert.equal(list[0].weekly.time, '08:30:00')
  const d2 = await proposal()
  await app.dismiss(d2.id)
  await assert.rejects(app.submit(d2.id), /失效/)
  const d3 = await proposal()
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  await assert.rejects(app.submit(d3.id), /失效/)
})

test('能修改自己和用户建立的原生计划，不泄露未授权工作区，撤权仅暂停助理所建计划', async () => {
  const { app, list, open } = schedules()
  await app.propose('main', lesson, planTurn())
  const req = { kind: 'schedule', scheduleId: 'user' }
  const entry = { ...list[0], id: 'user', title: '手动周报', involvedSessionIds: [] }
  list.push(entry, { ...entry, id: 'hidden', title: '私有标题', target: { kind: 'session', sessionId: 'b' } })
  assert.deepEqual((await open().plans()).map((e) => e.id).sort(), ['timer-0', 'user'])
  await assert.rejects(
    app.propose('main', { ...req, action: 'pause', scheduleId: 'hidden' }, { text: '暂停定时任务 hidden' }),
    /不可用/,
  )
  await app.propose('main', { ...req, action: 'pause' }, { text: '暂停手动周报' })
  assert.equal(entry.status, 'paused')
  await app.propose('main', { ...req, action: 'resume' }, { text: '恢复手动周报' })
  assert.equal(entry.status, 'active')
  await app.propose(
    'main',
    { ...req, action: 'update', when: '工作日 09:30' },
    { text: '把手动周报改为工作日 09:30' },
  )
  assert.deepEqual(entry.weekly.weekdays, [1, 2, 3, 4, 5])
  await open().save({ revision: 1, settings: { ...settings, workspaces: [] } })
  assert.deepEqual(
    list.map((e) => e.status),
    ['paused', 'active', 'active'],
  )
  assert.deepEqual(await app.plans(), [])
})

test('登记不等于完成，原生定时消息进入原有回执链路，重启不重报', async () => {
  const { app, transport, open, list } = schedules()
  const deliveries = []
  transport.postResult = async (caller, task, receipt) => deliveries.push({ caller, task, receipt })
  transport.inspect = async (id, msg, read) => {
    assert.deepEqual([id, msg, read], ['a', 'turn-123', true])
    return { status: 'completed', detail: '依据：learning.md' }
  }
  await app.propose('main', { ...lesson, feedback: 'main' }, planTurn())
  assert.equal((await app.snapshot()).plans[0].title, lesson.title)
  list[0].lastDelivery = { messageId: 'turn-123', targetSessionId: 'a', deliveredAt: '2026-12-23T08:00:00Z' }
  await app.supervise()
  await open().supervise()
  assert.equal(deliveries.length, 1)
  assert.equal(deliveries[0].caller, 'main')
  assert.equal((await app.snapshot()).tasks[0].status, 'completed')
})

test('时间中文写法，默认时刻只补明确的每日计划，禁止吞掉用户时刻或立即派发', async () => {
  const { app, list } = schedules()
  await app.save({ revision: 1, settings: { ...settings, mode: 'unrestricted', scheduleTime: '07:45' } })
  const req = { ...lesson, when: '每天' }
  for (const when of ['每天早上八点', '每天 10:35', '每天八点半']) {
    assert.equal((await app.propose('main', req, planTurn(when))).state, 'needs_clarification')
  }
  assert.equal(
    (await app.propose('main', { ...lesson, kind: 'task' }, planTurn())).state,
    'needs_clarification',
  )
  const result = await app.propose('main', req, planTurn('每天'))
  assert.equal(result.when, '每天 07:45')
  assert.equal(list[0].daily.time, '07:45:00')
  const when = '每天晚上八点十五分'
  await app.propose('main', { ...lesson, when }, planTurn(when))
  assert.equal(list[1].daily.time, '20:15:00')
  await assert.rejects(app.propose('main', { ...lesson, when }, planTurn(when)), /重复/)
  assert.equal(list.length, 2)
})

test('计划修改时保留否定、禁止截断时间，原生页改过的草稿不得提交', async () => {
  const { app, list } = schedules('confirm')
  await app.submit((await app.propose('main', lesson, planTurn())).id)
  const edit = { kind: 'schedule', scheduleId: list[0].id, action: 'update', when: '每天9点' }
  for (const text of ['别改每日拓展为每天9点', '把每日拓展改为每天9点半']) {
    assert.equal((await app.propose('main', edit, { text })).state, 'needs_clarification')
  }
  const draft = await app.propose('main', edit, { text: '把每日拓展改为每天9点' })
  list[0].updatedAt = '2026-12-24T10:00:00Z'
  await assert.rejects(app.submit(draft.id), /变化/)
})

test('撤权时显式选择继续运行，计划在助理中立即不可见', async () => {
  const { app, list } = schedules()
  await app.propose('main', lesson, planTurn())
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] }, keepSchedules: true })
  assert.equal(list[0].status, 'active')
  assert.deepEqual(await app.plans(), [])
})

test('定时任务默认成功进看板和简报，异常回发起会话，用户可指定反馈', async () => {
  for (const [status, feedback, count] of [
    ['completed', undefined, 0],
    ['failed', undefined, 1],
    ['completed', 'main', 1],
    ['failed', 'brief', 0],
  ]) {
    const { app, transport, list } = schedules()
    let posts = 0
    transport.inspect = async () => ({ status, detail: '任务结果' })
    transport.postResult = async () => {
      posts++
    }
    await app.propose('main', { ...lesson, feedback }, planTurn())
    list[0].lastDelivery = {
      messageId: 'feedback',
      targetSessionId: 'a',
      deliveredAt: '2026-12-23T10:00:00Z',
    }
    await app.supervise()
    assert.equal(posts, count)
    assert.equal((await app.snapshot()).tasks[0].status, status)
  }
})

test('声称只要闹钟不能创建有模型开销的任务，未设置每日时刻时不代填', async () => {
  const { app, list } = schedules()
  const request = { ...lesson, body: '喝水' }
  const alarm = await app.propose('main', request, { text: '帮我设个闹钟，每天早上8点提醒我喝水' })
  assert.equal(alarm.state, 'needs_clarification')
  assert.equal(
    (await app.propose('main', { ...lesson, when: '每天' }, planTurn('每天'))).state,
    'needs_clarification',
  )
  assert.equal(list.length, 0)
})

test('DSH 的毫秒格式也能识别同一计划，重名可用 ID 单独暂停', async () => {
  const { app, list } = schedules()
  await app.propose('main', lesson, planTurn())
  list[0].time = '08:00:00.000'
  await assert.rejects(app.propose('main', lesson, planTurn()), /重复/)
  list.push({ ...list[0], id: 'another' })
  await app.propose(
    'main',
    { kind: 'schedule', action: 'pause', scheduleId: 'another' },
    { text: '暂停每日拓展，ID another' },
  )
  assert.deepEqual(
    list.map((e) => e.status),
    ['active', 'paused'],
  )
})

test('倒计时、间隔、指定日期、月度和 Cron 交给原生调度器，时间无效时不登记', async () => {
  const { app, list } = schedules()
  for (const when of ['10分钟后', '每隔2小时', '2031-01-01 09:05', '每月3号 15:00', 'cron 0 8 * * *']) {
    await app.propose('main', { ...lesson, when }, planTurn(when))
  }
  assert.equal(list[0].after_seconds, 600)
  assert.equal(list[1].every_seconds, 7200)
  assert.equal(list[2].at.date, '2031-01-01')
  assert.equal(list[3].cron.expression, '0 15 3 * *')
  assert.equal(list[4].cron.expression, '0 8 * * *')
  for (const when of ['每隔10秒', '每天25点', '每天 08:68'])
    await assert.rejects(app.propose('main', { ...lesson, when }, planTurn(when)), /至少一分钟|时间无效/)
  assert.equal(list.length, 5)
})

test('忙时向同一交办追加原文，不创建第二项任务', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'running', detail: '正在分析' })
  const ref = { sessionId: 'a', start: 1, inputId: 'm' }
  transport.live = async () => ({ ref })
  const actions = []
  transport.control = async (...args) => {
    actions.push(args)
    return { state: 'queued' }
  }
  const request = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '分析视频' }
  await app.propose('main', request, { text: '请分析视频' })
  transport.list = async () => ({
    ...directory,
    sessions: directory.sessions.map((s) => ({ ...s, busy: s.id === 'a' })),
  })
  const text = '我更希望重点分析文件大小和修改时间'
  const out = await app.propose('main', { ...request, body: '补充要求：' + text }, { text })
  assert.equal(out.state, 'queued')
  assert.equal(actions[0][1], 'append')
  assert.equal((await app.snapshot()).tasks.length, 1)
})

test('模型控制只使用本轮查到的明确目标，能力询问不能中断', async () => {
  const { say, query, actions } = await controlFixture()
  const stop = () => query('session_control', { sessionId: 'b', action: 'stop' })
  await say('你不能暂停他吗')
  await query('session_status', { sessionId: 'b' })
  assert.equal(JSON.parse(await stop()).state, 'needs_clarification')
  assert.deepEqual(actions, [])
  await say('帮我把私人那边的私聊会话强制停了')
  assert.equal(JSON.parse(await stop()).state, 'choose')
  await query('session_status', { sessionId: 'b' })
  assert.equal(JSON.parse(await stop()).state, 'requested')
  await assert.rejects(stop(), /本轮/)
  assert.deepEqual(actions, [['stop', 'b']])
})

test('询问能否暂停时，不允许模型转成新交办重发', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  let sent = 0
  transport.send = async () => {
    sent++
  }
  const app = open()
  const reply = await app.propose(
    'main',
    { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '补充要求：分析封面' },
    { text: '你不能暂停他吗' },
  )
  assert.equal(reply.state, 'needs_clarification')
  assert.equal(sent, 0)
  assert.equal((await app.snapshot()).drafts.length, 0)
})

test('停用计划和否定句不触发中断，多候选不可凭推测追加', async () => {
  const { say, query, actions } = await controlFixture()
  for (const text of ['先别中断私聊', '不要停止私聊', '暂停私聊的定时计划', '我不希望暂停私聊']) {
    await say(text)
    await query('session_status', { sessionId: 'b' })
    await query('session_control', { sessionId: 'b', action: 'stop' })
  }
  await say('再补充一点，看看评论')
  await query('session_status', { sessionId: 'a' })
  await query('session_status', { sessionId: 'b' })
  await query('session_control', { sessionId: 'a', action: 'append' })
  assert.deepEqual(actions, [])
})

test('主动汇报按发起会话合并，忙时等待，重启后核对回复且不再唤醒', async () => {
  const { open, transport } = setup({
    ...settings,
    reportMode: undefined,
    reportDelay: 0,
    workspaces: [...settings.workspaces, { id: 'w2', deliver: true, read: true }],
  })
  transport.send = async ({ sessionId, beforeSend }) =>
    beforeSend({ sessionId, messageId: 'turn-' + sessionId })
  transport.inspect = async () => ({ status: 'completed', detail: '已完成核实，10 项测试通过' })
  const app = open()
  for (const [workspaceId, sessionId] of [
    ['w1', 'a'],
    ['w2', 'b'],
  ]) {
    const { id } = await app.propose('main', { kind: 'task', workspaceId, sessionId, body: '检查文件' })
    await app.submit(id)
  }
  const sent = [],
    links = []
  transport.prepareReport = async () => undefined
  await app.supervise()
  assert.deepEqual(
    (await app.snapshot()).tasks.map((t) => t.reportProgress),
    ['queued', 'queued'],
  )
  transport.prepareReport = async (caller, sender, n) => ({
    id: 'batch',
    after: 10,
    send: () => {
      sent.push([caller, n])
      return true
    },
  })
  transport.postResult = async (caller, key) => links.push(key)
  transport.reportOutcome = async () => 'pending'
  await Promise.all([app.supervise(), app.supervise()])
  assert.deepEqual(sent, [['main', 2]])
  assert.deepEqual(
    (await app.snapshot()).tasks.map((t) => t.reportProgress),
    ['waiting', 'waiting'],
  )
  assert.equal((await app.monitor()).reports.length, 0)
  assert.equal(app.reportContext('other', 'batch', 'a'), undefined)
  assert.equal(app.reportContext('main', 'arbitrary', 'a'), undefined)
  assert.match(app.reportContext('main', 'batch', 'a'), /已完成核实/)
  transport.reportOutcome = async () => 'spoken'
  await open().supervise()
  await open().supervise()
  assert.equal(links.length, 2)
  assert((await app.snapshot()).tasks.every((t) => !t.reportProgress))
  assert.equal(sent.length, 1)
  assert.equal(app.reportContext('main', 'batch', 'a'), undefined)
  assert.equal((await app.monitor()).tasks.length, 2)
})

test('普通结果按首条结束时间等候 15 秒，重启后不重置，明确已处理取消唤醒', async () => {
  const clock = Date.now,
    now = Date.now()
  try {
    Date.now = () => now
    const { app, transport, ref } = await returnedTask({ reportMode: 'active' })
    let sent = 0
    transport.prepareReport = async () => {
      sent++
    }
    await app.supervise()
    assert.equal(app.nextReportTime(), now + 15000)
    Date.now = () => now + 14999
    await app.supervise()
    assert.equal(sent, 0)
    await app.ack(ref)
    Date.now = () => now + 16000
    await app.supervise()
    assert.equal(sent, 0)
  } finally {
    Date.now = clock
  }
})
test('已收件但生成失败时只降级一张卡，不能自动再唤醒', async () => {
  const { app, transport } = await returnedTask({ reportMode: 'active', reportDelay: 0 })
  let sent = 0,
    card = 0
  transport.prepareReport = async () => ({
    id: 'k',
    after: 0,
    send: () => {
      sent++
      return true
    },
  })
  transport.reportOutcome = async () => 'fallback'
  transport.postResult = async () => {
    card++
  }
  for (let i = 0; i < 4; i++) await app.supervise()
  assert.deepEqual([sent, card], [1, 1])
  assert.equal(app.reports('main')[0].reportStatus, 'fallback')
})
test('临时错误仅投递前重试两次，明确额度不足直接回卡片', async () => {
  const clock = Date.now
  try {
    for (const [message, count] of [
      ['ETIMEDOUT', 3],
      ['额度不足', 1],
    ]) {
      const { app, transport } = await returnedTask({ reportMode: 'active', reportDelay: 0 })
      let sent = 0,
        card = 0,
        now = Date.now()
      Date.now = () => now
      transport.prepareReport = async () => {
        sent++
        throw Error(message)
      }
      transport.postResult = async () => {
        card++
      }
      for (let i = 0; i < 5; i++) {
        await app.supervise()
        now += 4000
      }
      assert.deepEqual([sent, card], [count, 1])
    }
  } finally {
    Date.now = clock
  }
})

test('单次指定反馈优先，附件名不作为任务标题，阶段数字不替代结论', async () => {
  for (const [text, active, card] of [
    ['后台做就行，不用告诉我', 0, 0],
    ['出了问题再找我', 0, 0],
    ['做完了直接告诉我', 1, 0],
    ['只发卡片', 0, 1],
    ['每天汇总一次给我', 0, 0],
  ]) {
    const { open, transport } = setup({
      ...settings,
      mode: 'unrestricted',
      reportDelay: 0,
      reportMode: 'active',
    })
    const app = open()
    let sends = 0,
      cards = 0
    transport.prepareReport = async () => ({
      id: 'send',
      after: 0,
      send: () => {
        sends++
        return true
      },
    })
    transport.postResult = async () => {
      cards++
    }
    transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
    transport.inspect = async () => ({
      status: 'completed',
      detail: '1/3 已读取\n2/3 校验\n3/3 结束\n结论：两份文件一致。',
    })
    const t = await app.propose(
      'main',
      {
        kind: 'task',
        workspaceId: 'w1',
        sessionId: 'a',
        brief: '比对附件',
        body: '@/tmp/image.png 检查文件',
      },
      { text: '请交办比对附件，' + text },
    )
    assert(t.executed, text)
    await app.supervise()
    const [row] = (await app.snapshot()).tasks
    assert.deepEqual([sends, cards], [active, card], text)
    assert.equal(row.title, '比对附件')
    assert.match(row.summary, /两份文件一致/)
  }
})

test('汇报轮能只读查询，不能采纳执行方的再次交办、项目创建、定时和停止要求', async () => {
  const { app, transport, ref } = await returnedTask({ reportMode: 'active', reportDelay: 0 })
  transport.prepareReport = async () => ({ id: 'receipt-id', after: 10, send: () => true })
  await app.supervise()
  let step, checkTool
  const agent = { session: { id: 'main' } }
  const tools = new Map()
  registerTools({
    gwAssistant: { assistant: app },
    tools: {
      guard(fn) {
        checkTool = fn
      },
      register: (t) => tools.set(t.name, t),
    },
    on: (name, f) => {
      if (name === 'agent/pre-step') step = f
    },
    agentPresets: { presetForSession: () => 'gw-assistant' },
  })
  const input = (id, senderSessionId) => ({
    id,
    source: { kind: 'agent-message', senderSessionId },
    content: [],
  })
  const run = (...messages) =>
    step({ messages, agent, turn: 5, signal: AbortSignal.timeout(3000) }, async () => ({
      kind: 'enter',
      messages,
    }))
  assert.equal((await run(input('forged', 'a'))).kind, 'reject')
  assert.equal((await run(input('receipt-id', 'other'))).kind, 'reject')
  const accepted = await run(input('receipt-id', 'a'))
  assert.equal(accepted.kind, 'enter')
  assert.match(accepted.messages.at(-1).content[0].text, /比对结束/)
  assert.match(checkTool({ agent, name: 'bash' }), /自动汇报/)
  assert.equal(checkTool({ agent, name: 'assistant_tasks' }), undefined)
  const call = (name) =>
    tools.get('assistant_' + name).execute(
      {
        draft: { kind: 'task' },
        create_project: { projectName: 'x' },
        schedule: { action: 'create' },
        session_control: { sessionId: 'a', action: 'stop' },
        task_manage: { taskId: ref.taskId, action: 'close' },
        goal: { sessionId: 'a', action: 'resume' },
      }[name] ?? {},
      { agent },
    )
  assert((await call('tasks')).includes(ref.taskId))
  for (const name of ['draft', 'create_project', 'schedule', 'session_control', 'task_manage', 'goal'])
    await assert.rejects(call(name), /只读/)
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  await assert.rejects(call('tasks'), /只读/)
  assert.equal(app.reportContext('main', 'receipt-id', 'a'), undefined)
  await app.save({ revision: 2, settings })
  assert.equal(app.reportContext('main', 'receipt-id', 'a'), undefined)
})

test('撤销后重新授权，不补发排队中的旧结果', async () => {
  const { app, transport } = await returnedTask({ reportMode: 'active', reportDelay: 0 })
  let attempts = 0
  transport.prepareReport = async () => {
    attempts++
  }
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  await app.save({ revision: 2, settings })
  await app.supervise()
  assert.equal(attempts, 0)
})
test('指定每日汇总只在下一次简报时刻唤醒，用户未要求时不创建定时计划', async () => {
  const now = Date.now
  let date = new Date(2026, 11, 23, 14, 20)
  Date.now = () => date.getTime()
  try {
    const { open, transport } = setup({
      ...settings,
      mode: 'unrestricted',
      briefing: { mode: 'manual', time: '09:00', day: 1 },
    })
    transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
    transport.inspect = async () => ({ status: 'completed', detail: '原始结论' })
    let sent = 0
    transport.prepareReport = async () => ({
      id: 'batch',
      after: 0,
      send: () => {
        sent++
        return true
      },
    })
    const app = open()
    await app.propose(
      'main',
      { kind: 'task', body: '检查', workspaceId: 'w1', sessionId: 'a' },
      { text: '帮我检查，每天汇总一次给我' },
    )
    await app.supervise()
    assert.equal(sent, 0)
    date = new Date(2026, 11, 24, 9, 0)
    assert.equal(app.nextReportTime(), Infinity)
    await open().supervise()
    assert.equal(sent, 1)
  } finally {
    Date.now = now
  }
})

test('仅看板结果正常保留一小时，没有聊天未读和额外调用', async () => {
  const { open, transport } = setup({ ...settings, reportMode: 'board', autoSummary: true })
  const app = open()
  transport.send = async ({ beforeSend }) => beforeSend({ sessionId: 'a', messageId: 'm' })
  transport.inspect = async () => ({ status: 'completed', detail: '12 项测试通过' })
  transport.postResult = async () => assert.fail('不应写入聊天')
  const { id } = await app.propose('main', {
    kind: 'task',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '测一下',
  })
  await app.submit(id)
  await app.supervise()
  const view = await app.monitor()
  assert.equal(view.reports.length, 0)
  assert.equal(view.tasks.length, 1)
  assert.equal(app.watching(), false)
})

function multiWorkspace(config = {}) {
  const { open, transport } = setup({
    ...settings,
    mode: 'unrestricted',
    workspaces: [...settings.workspaces, { id: 'w2', read: true, deliver: true }],
    ...config,
  })
  const app = open()
  const sent = []
  transport.send = async ({ sessionId, beforeSend, onDispatch }) => {
    const ref = { sessionId, messageId: crypto.randomUUID() }
    await beforeSend(ref)
    onDispatch()
    sent.push(sessionId)
    return ref
  }
  const a = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '让他再试一下再搜一次？' }
  const b = { kind: 'task', workspaceId: 'w2', sessionId: 'b', body: '查一下模式加载失败' }
  return { app, transport, sent, a, b }
}

test('同轮第一项投递受阻不留下审批，也不拦截另一工作区，重复工具调用只发一次', async () => {
  const { app, sent, a, b } = multiWorkspace()
  await app.submit((await app.propose('main', { ...a, body: '旧任务' })).id)
  const turn = { text: '1.让他再试一下再搜一次？ 2.查一下模式加载失败' }
  await assert.rejects(app.propose('main', a, turn), /待核对/)
  const attempts = await Promise.allSettled([app.propose('main', b, turn), app.propose('main', b, turn)])
  assert.equal(attempts.filter((r) => r.status === 'fulfilled' && r.value.executed).length, 1)
  assert.deepEqual(sent, ['a', 'b'])
  assert.deepEqual((await app.snapshot()).drafts, [])
})

test('已结束的待核对回执保留历史，允许用户追问，独立任务同时投递', async () => {
  const { app, transport, sent, a, b } = multiWorkspace()
  transport.inspect = async () => ({
    status: 'review',
    ended: true,
    detail: '该轮有工具调用失败，请核对结果',
  })
  const first = await app.propose('main', { ...a, body: '调研' }, { text: '交办调研' })
  const turn = { text: '1.让他再试一下再搜一次？ 2.查一下模式加载失败' }
  const [retry, other] = await Promise.all([app.propose('main', a, turn), app.propose('main', b, turn)])
  assert.deepEqual(sent.sort(), ['a', 'a', 'b'])
  assert.notEqual(retry.taskId, other.taskId)
  const tasks = await app.tasks()
  assert.equal(tasks.find((t) => t.id === first.taskId).status, 'review')
  assert.equal(tasks.find((t) => t.id === retry.taskId).previousTaskId, first.taskId)
  assert.deepEqual((await app.snapshot()).drafts, [])
})

test('多项交办按回执编号控制原轮，省略编号、编号失效或目标已结束都不误停', async () => {
  const { app, transport, a, b } = multiWorkspace()
  const active = new Set(['a', 'b'])
  transport.inspect = async (id) =>
    active.has(id) ? { status: 'running', detail: '执行中' } : { status: 'completed', detail: '已完成' }
  transport.live = async (sessionId, inputId) => ({ ref: { sessionId, inputId, start: 20 } })
  const actions = []
  transport.control = async (ref, action, check, caller, body) => {
    assert(check())
    actions.push([ref.sessionId, action, body])
    return { state: 'requested' }
  }
  const turn = { text: '分别交办搜索和查模式' }
  const first = await app.propose('main', a, turn)
  const second = await app.propose('main', b, turn)
  assert.deepEqual([first.item, second.item], [1, 2])
  const say = (text) => app.command('main', { text }, turn)
  assert.equal((await say('暂停一下吧')).state, 'choose')
  assert.equal((await say('暂停第三项')).state, 'choose')
  await say('给第一项补充要求：核对出处')
  await say('让第二个停一下')
  active.delete('b')
  assert.equal((await say('暂停第2项')).state, 'choose')
  assert.deepEqual(actions, [
    ['a', 'append', '核对出处'],
    ['b', 'stop', undefined],
  ])
})

test('同工作区默认互斥，显式开启并行只允许不同会话，执行中目标仍拒绝重复交办', async () => {
  for (const parallelSessions of [false, true]) {
    const { app, transport, a, sent } = multiWorkspace({ parallelSessions })
    transport.list = async () => ({
      ...directory,
      sessions: [...directory.sessions, { ...directory.sessions[1], id: 'c', title: '第二会话' }],
    })
    transport.inspect = async () => ({ status: 'running', detail: '处理中' })
    const turn = { text: '分别交办两项工作' }
    const results = await Promise.allSettled([
      app.propose('main', a, turn),
      app.propose('main', { ...a, sessionId: 'c' }, turn),
    ])
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, parallelSessions ? 2 : 1)
    await assert.rejects(app.propose('main', { ...a, sessionId: sent[0] }, { text: '再交办' }), /执行中/)
    assert.equal(sent.length, parallelSessions ? 2 : 1)
    assert.deepEqual((await app.snapshot()).drafts, [])
  }
})

test('并发时先调用的目标查询较慢，编号仍按请求顺序，失败项不转指其他会话', async () => {
  const { app, transport, a, b } = multiWorkspace()
  const gate = Promise.withResolvers()
  let first = true
  transport.list = async () => {
    if (first) {
      first = false
      await gate.promise
    }
    return directory
  }
  const turn = { text: '分别交办第一项和第二项' }
  const pending = app.propose('main', a, turn)
  const fast = await app.propose('main', b, turn)
  gate.resolve()
  const slow = await pending
  assert.deepEqual([slow.item, fast.item], [1, 2])
  const next = { text: '分别发给甲和乙' }
  await assert.rejects(app.propose('main', { ...a, sessionId: '归档目标' }, next), /不可用/)
  transport.inspect = async () => ({ status: 'completed', detail: '3 项测试通过' })
  const sent = await app.propose('main', b, next)
  assert.equal(sent.item, 2)
  assert.equal((await app.command('main', { text: '暂停第一项' }, next)).state, 'choose')
})

test('原轮已结束且只记看板时，不再监听旧会话或反复翻查历史', async () => {
  const { app, transport, a } = multiWorkspace({ reportMode: 'board' })
  transport.inspect = async () => ({
    status: 'review',
    ended: true,
    detail: '该轮有工具调用失败，请核对结果',
  })
  await app.propose('main', a, { text: '请交办检索' })
  const [review] = await app.tasks()
  assert.equal(app.watching('a'), false)
  transport.inspect = async () => ({ status: 'review', detail: '未找到对应的输入记录' })
  const [cached] = await app.tasks()
  assert.equal(cached.receipt, review.receipt)
  assert.equal(cached.detail, review.detail)
})

test('自动投递丢失回执时保留原任务，下一轮未核对到输入仍禁止重发', async () => {
  const { app, transport, a, sent } = multiWorkspace()
  const send = transport.send
  transport.send = async (args) => {
    await send(args)
    throw Error('回执丢失')
  }
  await assert.rejects(app.propose('main', a, { text: '交办搜索' }), /丢失/)
  const snap = await app.snapshot()
  assert.equal(snap.drafts.length, 0)
  assert.equal(snap.tasks.length, 1)
  assert.equal(snap.tasks[0].status, 'review')
  await assert.rejects(app.propose('main', a, { text: '再搜一次' }), /待核对/)
  assert.deepEqual(sent, ['a'])
})

test('新会话的空目标和实际会话 ID 共用本轮防重复记录', async () => {
  const { app, transport, a, sent } = multiWorkspace()
  transport.inspect = async () => ({ status: 'completed', detail: '已完成' })
  const send = transport.send
  transport.send = (args) => send({ ...args, sessionId: 'a' })
  const turn = { text: '开个新会话并交办查询' }
  const created = await app.propose('main', { ...a, sessionId: '' }, turn)
  assert.equal(created.sessionId, 'a')
  await assert.rejects(app.propose('main', a, turn), /本轮已执行/)
  assert.deepEqual(sent, ['a'])
})

test('直发回归：第二项提到不用反复登录，两项均直接送达一次', async () => {
  const { app, sent, a, b } = multiWorkspace()
  const turn = { text: '让甲排查配置，同时让乙调研浏览器，保持同一个浏览器应该就不用多次登录了吧？' }
  const results = await Promise.all([
    app.propose('main', { ...a, body: '排查配置' }, turn),
    app.propose('main', { ...b, body: '调研浏览器能否不用多次登录' }, turn),
  ])
  assert.deepEqual(
    results.map((r) => r.state),
    ['tracking', 'tracking'],
  )
  assert.deepEqual(sent.sort(), ['a', 'b'])
  assert.deepEqual((await app.snapshot()).drafts, [])
})

test('直发回归：无限制模式直接交办含执行限制的任务', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const body = '如果检查失败就汇报，不要改代码'
  transport.send = async ({ onDispatch }) => {
    onDispatch()
    return { sessionId: 'a', messageId: 'm' }
  }
  const result = await app.propose(
    'main',
    { kind: 'task', workspaceId: 'w1', sessionId: 'a', body },
    { text: '交给测试，' + body },
  )
  assert.equal(result.executed, true)
  assert.equal((await app.snapshot()).drafts.length, 0)
})

for (const action of ['保存', '重启']) {
  test('草稿回归：' + action + '后两份待确认交办仍在', async () => {
    const { open } = setup(settings)
    const app = open()
    for (const body of ['检查网页', '核对报告']) {
      await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body })
    }
    assert.equal((await app.snapshot()).drafts.length, 2)
    if (action === '保存') await app.save({ settings, revision: 1 })
    const after = action === '保存' ? app : open()
    assert.equal((await after.snapshot()).drafts.length, 2)
  })
}

test('草稿回归：切至无限制模式不会补发，重新打开后可确认、丢弃各一份', async () => {
  const { open, transport } = setup(settings)
  const app = open()
  const base = { workspaceId: 'w1', sessionId: 'a' }
  const task = await app.propose('main', { ...base, kind: 'task', body: '测试' })
  const message = await app.propose('main', { ...base, kind: 'message', body: '询问' })
  const sent = []
  transport.send = async ({ message, beforeSend, onDispatch }) => {
    const ref = { sessionId: 'a', messageId: 'm' }
    await beforeSend(ref)
    onDispatch()
    sent.push(message)
    return ref
  }
  await app.save({ settings: { ...settings, mode: 'unrestricted' }, revision: 1 })
  assert.equal((await open().monitor()).drafts, 2)
  assert.deepEqual(sent, [])
  await open().dismiss(task.id)
  await open().submit(message.id)
  assert.deepEqual(sent, ['询问'])
  assert.deepEqual((await open().snapshot()).drafts, [])
  await assert.rejects(open().submit(message.id), /失效/)
})

test('草稿回归：仅清理撤权目标，恢复管理权限不会复活旧稿', async () => {
  const both = { ...settings, workspaces: [...settings.workspaces, { id: 'w2', read: true, deliver: true }] }
  const { open } = setup(both)
  const app = open()
  const kept = await app.propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '保留' })
  const removed = await app.propose('main', { kind: 'task', workspaceId: 'w2', sessionId: 'b', body: '移除' })
  await app.save({ settings, revision: 1 })
  await open().save({ settings: both, revision: 2 })
  assert.deepEqual(
    (await open().snapshot()).drafts.map((d) => d.id),
    [kept.id],
  )
  await assert.rejects(open().submit(removed.id), /失效/)
})

test('草稿回归：单次消息在入队前受阻保留原稿，入队后丢回执不能重复确认', async () => {
  const { open, transport } = setup(settings)
  const { id } = await open().propose('main', {
    kind: 'message',
    workspaceId: 'w1',
    sessionId: 'a',
    body: '检查',
  })
  for (const sent of [false, true]) {
    transport.send = async ({ beforeSend, onDispatch }) => {
      await beforeSend({ sessionId: 'a', messageId: 'm' })
      if (sent) onDispatch()
      throw Error(sent ? '丢回执' : '目标忙')
    }
    await assert.rejects(open().submit(id), sent ? /丢回执/ : /目标忙/)
    assert.equal((await open().snapshot()).drafts.length, sent ? 0 : 1)
  }
})

test('直发回归：明确暂停投递与给执行者的限制分开处理', async () => {
  const { app, sent, a } = multiWorkspace()
  const request = { ...a, body: '检查测试环境，不要执行部署脚本' }
  for (const text of ['先别发任务', '不要发任何消息', '暂时不要给他发', '只起草，不交办']) {
    const result = await app.propose('main', request, { text })
    assert.equal(result.executed, false, text)
    await app.dismiss(result.id)
  }
  const result = await app.propose('main', request, { text: '交给测试，' + request.body })
  assert.equal(result.executed, true)
  assert.deepEqual(sent, ['a'])
})

test('草稿回归：同工作区给两个目标的相同要求分别保留', async () => {
  const { open } = setup(settings)
  const app = open()
  const request = { kind: 'task', workspaceId: 'w1', body: '检查数据' }
  const old = await app.propose('main', { ...request, sessionId: 'a' })
  const fresh = await app.propose('main', { ...request, sessionId: '' })
  assert.deepEqual(
    (await open().snapshot()).drafts.map((d) => d.id),
    [old.id, fresh.id],
  )
})

test('草稿回归：重提交遇忙保留原稿，成功时原位转成任务', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const request = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '核对数据' }
  const draft = await app.propose('main', request, { text: '先起草，核对数据' })
  const send = () => app.propose('main', request, { text: '交给甲核对数据' })
  transport.send = async () => {
    throw Error('忙')
  }
  await assert.rejects(send(), /忙/)
  assert.equal((await open().snapshot()).drafts[0]?.id, draft.id)
  transport.send = async ({ beforeSend, onDispatch }) => {
    const ref = { sessionId: 'a', messageId: 'm' }
    await beforeSend(ref)
    onDispatch()
    return ref
  }
  assert.equal((await send()).taskId, draft.id)
  assert.deepEqual((await open().snapshot()).drafts, [])
})

test('同轮多图按目标选择，工具不能指定任意附件，后续纯文字不继承图片', async () => {
  const { app, transport, a, b } = multiWorkspace()
  const sent = []
  transport.send = async ({ images, sessionId }) => {
    sent.push(images?.map((i) => i.attachmentId))
    return { sessionId, messageId: 'm' }
  }
  const turn = {
    text: '甲看第二张，乙看第一张',
    images: [{ attachmentId: 'first' }, { attachmentId: 'second' }],
  }
  await app.propose('main', { ...a, imageNumbers: '2' }, turn)
  await app.propose('main', { ...b, imageNumbers: '1' }, turn)
  await app.propose('main', { ...a, images: turn.images }, { text: '另问甲' })
  await app.propose(
    'main',
    { ...b, imageNumbers: 'none' },
    { ...turn, deliveries: undefined, consumed: false },
  )
  assert.deepEqual(sent, [['second'], ['first'], undefined, undefined])
  await assert.rejects(app.propose('main', { ...a, imageNumbers: '2' }, { text: '查一下' }), /图片序号/)
})

test('图文交办保存后重新打开，确认仍发原图片', async () => {
  const { open, transport, rows } = setup(settings)
  const images = [{ attachmentId: 'test', width: 11, height: 13, bytes: 120, mediaType: 'image/png' }]
  const order = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查图片' }
  const { id } = await open().propose('main', order, { text: '检查图片', images })
  const { recordSchema } = await import('../src/assistant.ts')
  rows.set(id, recordSchema.parse(JSON.parse(JSON.stringify(rows.get(id)))))
  await open().save({ settings, revision: 1 })
  const sent = []
  transport.send = async (r) => {
    sent.push(r.images)
    const ref = { sessionId: 'a', messageId: 'm' }
    await r.beforeSend(ref)
    r.onDispatch()
    return ref
  }
  await open().submit(id)
  assert.deepEqual(sent, [images])
  assert.deepEqual((await open().snapshot()).drafts, [])
})

test('同一目标同一文字但不同图片的草稿分别保留', async () => {
  const { open } = setup(settings)
  for (const attachmentId of ['first', 'second']) {
    await open().propose(
      'main',
      { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查图片' },
      {
        text: '检查图片',
        images: [{ attachmentId, width: 11, height: 13, bytes: 120, mediaType: 'image/png' }],
      },
    )
  }
  assert.deepEqual((await open().snapshot()).drafts.map((d) => d.images[0].attachmentId).sort(), [
    'first',
    'second',
  ])
})

test('无限制助理核对旧任务后可同轮重试一次，看板操作本身不发送消息', async () => {
  const { app, transport, sent, a } = multiWorkspace()
  transport.idleForReview = async () => true
  const { taskId } = await app.propose('main', a, { text: '请交办检索' })
  const turn = { text: '结束那条没跑起来的旧记录，再交办一次' }
  const close = () => app.manageTask(turn, { taskId, action: 'close' })
  await assert.rejects(app.propose('main', a, turn), /待核对/)
  await assert.rejects(close(), /assistant_tasks/)
  const [old] = await app.taskHistory(turn)
  assert.deepEqual(old.actions, ['read', 'close'])
  const result = await close()
  assert.equal(result.status, 'closed')
  assert.equal(result.hidden, true)
  assert.equal(result.unread, false)
  assert.deepEqual(sent, ['a'])
  assert.equal((await app.propose('main', a, turn)).executed, true)
  await assert.rejects(app.propose('main', a, turn), /重复提交/)
  assert.deepEqual(sent, ['a', 'a'])
})

test('助理已读与网页规则一致，能恢复与归档，不能删除或变更执行结果', async () => {
  const { app, transport, a, sent } = multiWorkspace()
  transport.inspect = async () => ({ status: 'completed', detail: '交付报告' })
  const { taskId } = await app.propose('main', a, { text: '请交办检索' })
  const turn = { text: '整理看板' }
  for (const [action, hidden] of [
    ['read', true],
    ['restore', false],
    ['archive', true],
  ]) {
    const [row] = await app.taskHistory(turn)
    assert(row.actions.includes(action))
    const result = await app.manageTask(turn, { taskId, action })
    assert.equal(result.hidden, hidden)
    assert.equal(result.unread, false)
    assert.equal(result.status, 'completed')
  }
  await assert.rejects(app.manageTask(turn, { taskId, action: 'delete' }))
  assert.deepEqual(sent, ['a'])
})

test('看板管理拒绝忙碌、回执已变、同步失败及权限不足，不能靠读回执结束活动任务', async () => {
  const { app, transport, a } = multiWorkspace()
  const { taskId } = await app.propose('main', a, { text: '请交办检索' })
  const turn = { text: '结束跟踪' }
  const manage = (action = 'close') => app.manageTask(turn, { taskId, action })
  transport.idleForReview = async () => false
  transport.inspect = async () => ({ status: 'review', answered: true, detail: '尚待核对' })
  await app.taskHistory(turn)
  await assert.rejects(manage(), /空闲/)
  await assert.rejects(manage('read'), /空闲/)
  transport.inspect = async () => {
    throw Error('读取失败')
  }
  await assert.rejects(manage(), /同步/)
  transport.inspect = async () => ({ status: 'review', detail: '新回执' })
  transport.idleForReview = async () => true
  await assert.rejects(manage(), /已变化/)
  await app.taskHistory(turn)
  await app.save({
    revision: 1,
    settings: { ...settings, mode: 'unrestricted', workspaces: [{ id: 'w1', read: true, deliver: false }] },
  })
  await assert.rejects(manage(), /授权|管理/)
  assert.equal((await app.taskHistory(turn))[0].actions, undefined)
  await assert.rejects(manage(), /管理|assistant_tasks/)
  await app.save({ revision: 2, settings: { ...settings, mode: 'assistant' } })
  await app.taskHistory(turn)
  await assert.rejects(manage(), /无限制/)
  assert.equal((await app.tasks())[0].status, 'review')
})

test('一次交办的发送回执丢失时，即使当轮结束跟踪也不能放开同一目标的重复发送', async () => {
  const { app, transport, sent, a } = multiWorkspace()
  const send = transport.send
  transport.send = async (args) => {
    await send(args)
    throw Error('回执丢失')
  }
  transport.idleForReview = async () => true
  const turn = { text: '交办检索，如果回执丢了就结束跟踪' }
  await assert.rejects(app.propose('main', a, turn), /丢失/)
  const [row] = await app.taskHistory(turn)
  await app.manageTask(turn, { taskId: row.id, action: 'close' })
  await assert.rejects(app.propose('main', a, turn), /重复提交/)
  assert.deepEqual(sent, ['a'])
})

test('看板操作等待目标状态时，网页已读不能被过期的结束跟踪覆盖', async () => {
  const { app, transport, a } = multiWorkspace()
  const { taskId } = await app.propose('main', a, { text: '交办检索' })
  const turn = { text: '结束旧任务跟踪' }
  const [old] = await app.taskHistory(turn)
  transport.idleForReview = async () => {
    await app.ack({ taskId, receipt: old.receipt })
    return true
  }
  await assert.rejects(app.manageTask(turn, { taskId, action: 'close' }), /已变化/)
  const [row] = await app.taskHistory(turn)
  assert.equal(row.status, 'review')
  assert.equal(row.unread, false)
  assert.equal(row.hidden, false)
})

test('旧回执在重新核对时已证实启动失败，更新原任务并允许明确要求的重试，无须手动关闭', async () => {
  const { app, transport, a, sent } = multiWorkspace()
  const { taskId } = await app.propose('main', a, { text: '交办检索' })
  const turn = { text: '核对后重试搜索' }
  await assert.rejects(app.propose('main', a, turn), /待核对/)
  transport.inspect = async () => ({ status: 'failed', detail: '工作目录不可用，原消息已撤出队列' })
  const [failed] = await app.taskHistory(turn)
  assert.equal(failed.id, taskId)
  assert.equal(failed.status, 'failed')
  assert(!failed.actions.includes('close'))
  assert.deepEqual(sent, ['a'])
  const retry = await app.propose('main', a, turn)
  assert.equal(retry.executed, true)
  assert.notEqual(retry.taskId, taskId)
  await assert.rejects(app.propose('main', a, turn), /重复提交/)
  assert.deepEqual(sent, ['a', 'a'])
})

test('点名补充的否定限制原样进入目标，撤销发送的否定句不操作', async () => {
  const { say, query, actions } = await controlFixture()
  for (const text of [
    '先别给私聊补充要求：不要重启',
    '能不能给私聊补充要求：不要重启？',
    '给私聊补充要求：不要重启，先汇报',
  ]) {
    await say(text)
    await query('session_status', { sessionId: 'b' })
    await query('session_control', { sessionId: 'b', action: 'append' })
  }
  assert.deepEqual(actions, [['append', 'b']])
})

function projectNotes(t) {
  const path = mkdtempSync(join(tmpdir(), 'gw-handoff-'))
  const memory = new Memory(':memory:')
  t.after(() => {
    memory.close()
    rmSync(path, { recursive: true, force: true })
  })
  const scope = {
    ...settings,
    mode: 'unrestricted',
    sources: [{ id: '笔记', path, writable: true }],
    workspaces: [...settings.workspaces, { id: 'w2', read: true, deliver: true }],
  }
  const { open, transport } = setup(scope)
  const app = open(memory)
  const write = (title, body, extra = {}) =>
    app.propose(
      'main',
      {
        kind: 'write',
        category: 'project',
        source: '笔记',
        title,
        body,
        workspaceId: 'w1',
        sessionId: 'a',
        ...extra,
      },
      { text: '记录项目交接 ' + title + ' ' + body },
    )
  return { app, write, transport, scope, memory, reopen: () => open(memory) }
}

test('换 Main 后通过交接接续项目，撤销权限后关键词、原 ID 和自动召回都不可用', async (t) => {
  const { write, reopen, scope } = projectNotes(t)
  assert((await write('星湾', '暂停采集，下一步核对温度。')).executed)
  const fresh = reopen()
  const handoff = JSON.parse(fresh.context('继续上次的')).handoff
  assert.equal(handoff.project.title, '星湾')
  assert.match(handoff.project.text, /暂停采集/)
  assert.equal(handoff.project.category, 'project')
  const [note] = fresh.search('温度')
  assert.equal(fresh.read(note.id).title, '星湾')
  await fresh.save({ settings: { ...scope, workspaces: [] }, revision: 1 })
  assert.deepEqual(fresh.search('温度'), [])
  assert.throws(() => fresh.read(note.id), /无权/)
  assert.doesNotMatch(fresh.context('继续星湾'), /星湾|暂停采集/)
})

test('同工作区两个项目不能靠最近更新时间猜测，指定项目只召回相应限制', async (t) => {
  const { app, write } = projectNotes(t)
  await write('星湾', '温度采集已暂停')
  await write('雏鸟', '继续排版，不改配色')
  const undecided = JSON.parse(app.context('继续上次的'))
  assert.deepEqual(
    JSON.parse(app.context('继续上次的。只说项目名称和下一步，别做实际操作。')).handoff,
    undecided.handoff,
  )
  assert.equal(undecided.handoff.clarify, true)
  assert.equal(undecided.handoff.candidates.length, 2)
  assert.doesNotMatch(JSON.stringify(undecided), /不改配色|温度采集/)
  const specific = JSON.parse(app.context('继续星湾')).handoff
  assert.equal(specific.project.title, '星湾')
  assert.match(specific.project.text, /温度采集/)
  assert.doesNotMatch(JSON.stringify(specific), /不改配色/)
})

test('项目按关注绑定实际交办，切换助理保留动态进度，取消关注仍可读笔记但停止追加进度', async (t) => {
  const { app, write, reopen, transport } = projectNotes(t)
  await write('星湾', '保留 Windows 采集暂停的决定。')
  await app.pin({ workspaceId: 'w1', sessionId: 'a', pinned: true })
  transport.send = async ({ beforeSend }) => {
    const ref = { sessionId: 'a', messageId: 'm' }
    await beforeSend(ref)
    return ref
  }
  transport.inspect = async () => ({ status: 'review', detail: '已核实温度显示，等待验收。' })
  const { taskId } = await app.propose(
    'main',
    { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查温度显示' },
    { text: '交办检查温度显示' },
  )
  await app.tasks()
  const read = () => JSON.parse(reopen().context('接着做星湾')).handoff
  assert.equal(read().tasks[0].id, taskId)
  assert.equal(read().tasks[0].status, 'review')
  assert.match(read().tasks[0].progress, /等待验收/)
  await app.pin({ workspaceId: 'w1', sessionId: 'a', pinned: false })
  assert.deepEqual(read().tasks, [])
  assert.match(read().project.text, /暂停/)
})

test('个人事实与推测分栏，更正和删除沿用原笔记流程，不能把个人资料变成项目', async (t) => {
  const { app, reopen } = projectNotes(t)
  const save = (category, title, body, noteId) =>
    app.propose(
      'main',
      { kind: 'write', source: '笔记', title, body, category, noteId },
      { text: (noteId ? '更正' : '记住') + body },
    )
  await save('fact', '语种', '我喜欢中文')
  await save('inference', '设备', '可能喜欢小屏')
  const info = JSON.parse(reopen().context('你好')).profile
  assert.equal(info.facts[0].text, '我喜欢中文')
  assert.equal(info.inferences[0].text, '可能喜欢小屏')
  const id = info.inferences[0].id
  await save('fact', '设备', '我喜欢大屏', id)
  const updated = JSON.parse(app.context('你好')).profile
  assert.equal(updated.facts.length, 2)
  assert.equal(updated.inferences.length, 0)
  await assert.rejects(save('project', '设备', '不可跨类型', id), /分别维护/)
  const draft = await app.propose('main', { kind: 'forget', noteId: id }, { text: '忘掉设备偏好' })
  assert.equal(draft.executed, false)
  await app.submit(draft.id)
  assert.throws(() => reopen().read(id), /无权/)
})

test('分组交接绑定原来每个成员，更换分组或撤销任一成员后不泄露混合摘要', async (t) => {
  const { app, scope, write, transport } = projectNotes(t)
  const groups = [
    {
      name: '联调',
      members: [
        { workspaceId: 'w1', sessionId: 'a' },
        { workspaceId: 'w2', sessionId: 'b' },
      ],
    },
  ]
  await app.save({ settings: { ...scope, groups }, revision: 1 })
  await write('联调', '联合校对秘密样本', { workspaceId: undefined, sessionId: undefined, group: '联调' })
  const [note] = app.search('秘密样本')
  assert.equal(app.read(note.id).entry.members.length, 2)
  transport.contains = (w, id) => id !== 'b'
  assert.doesNotMatch(app.context('联调'), /秘密样本/)
  await app.save({ settings: { ...scope, groups: [], workspaces: settings.workspaces }, revision: 2 })
  assert.deepEqual(app.search('秘密样本'), [])
  assert.throws(() => app.read(note.id), /无权/)
})

test('指名其他项目或仅提到上次，不带出唯一交接，记录不能忽略项目绑定', async (t) => {
  const { app, write } = projectNotes(t)
  await write('星湾', '只在星湾保留的限制', { category: undefined })
  assert.equal(JSON.parse(app.context('继续上次的')).handoff.project.title, '星湾')
  assert.doesNotMatch(app.context('继续雏鸟'), /星湾/)
  assert.doesNotMatch(app.context('上次天气预报准吗'), /星湾/)
  await assert.rejects(write('星湾', '不要写进全局档案', { category: 'fact' }), /项目/)
  await assert.rejects(write('星湾', '缺少工作区', { workspaceId: undefined }), /工作区/)
  await assert.rejects(
    write('星湾', '不要混用分组', { workspaceId: undefined, group: '联调' }),
    /工作区|分组/,
  )
})

test('定时检索默认关闭，逐次核实原生投递、会话、授权，仅分享确认事实与同位置交接', async (t) => {
  const { scope, memory } = projectNotes(t)
  const { list, open } = schedules()
  const app = open(memory)
  await app.save({ revision: 1, settings: scope })
  await app.propose('main', lesson, planTurn())
  list[0].lastDelivery = { messageId: 'clock', targetSessionId: 'a', deliveredAt: '2026-12-23T08:00:00Z' }
  const save = (category, body, extra = {}) =>
    app.propose(
      'main',
      { kind: 'write', source: '笔记', title: '学习', body, category, ...extra },
      { text: '记住' + body },
    )
  await save('fact', '习惯使用中文')
  await save('inference', '可能想学法语')
  await save('project', '本周暂停实验', { workspaceId: 'w1', sessionId: 'a' })
  await save('project', '另外一个项目', { workspaceId: 'w2' })
  const lookup = (session = 'a', id = 'clock') => app.scheduledMemory(session, id, '学习')
  await assert.rejects(lookup(), /未开启/)
  await app.save({ revision: 2, settings: { ...scope, scheduleMemory: true } })
  const result = JSON.stringify(await lookup())
  assert.match(result, /习惯使用中文/)
  assert.match(result, /暂停实验/)
  assert.doesNotMatch(result, /另一个项目|另外一个项目|想学法语|callerId|workspaceId|gw-assistant/)
  await assert.rejects(lookup('b'), /无权/)
  await assert.rejects(lookup('a', 'forged'), /无权/)
  list.push({ ...list[0], id: 'outside' })
  await assert.rejects(lookup(), /无权/)
  list.pop()
  await app.save({ revision: 3, settings: { ...scope, scheduleMemory: true, workspaces: [] } })
  await assert.rejects(lookup(), /无权/)
})

test('交接记录目录不能再作为普通资料源挂载绕过项目授权', async (t) => {
  const { scope, write, app } = projectNotes(t)
  await write('星湾', '保留采集限制')
  const scoped = join(scope.sources[0].path, 'gw-assistant', '.records')
  await assert.rejects(
    app.save({
      revision: 1,
      settings: { ...scope, workspaces: [], sources: [{ id: '普通', path: scoped, writable: false }] },
    }),
    /交接记录目录/,
  )
})

test('普通更正不能扩大原会话范围，不能跟随分组删减交接的成员', async (t) => {
  const { app, write, scope } = projectNotes(t)
  await write('星湾', '原始记录')
  const [n] = app.search('原始记录')
  await write('星湾', '更新记录', { noteId: n.id, sessionId: undefined })
  assert.deepEqual(app.read(n.id).entry.members, [{ workspaceId: 'w1', sessionId: 'a' }])
  const members = [
    { workspaceId: 'w1', sessionId: 'a' },
    { workspaceId: 'w2', sessionId: 'b' },
  ]
  const change = (revision, ms) =>
    app.save({ revision, settings: { ...scope, groups: [{ name: '联调', members: ms }] } })
  await change(1, members)
  const group = { workspaceId: undefined, sessionId: undefined, group: '联调' }
  await write('联调', '旧样本', group)
  const [joint] = app.search('旧样本')
  await change(2, members.slice(0, 1))
  await write('联调', '混合样本', { ...group, noteId: joint.id })
  assert.deepEqual(app.read(joint.id).entry.members, members)
  await app.save({ revision: 3, settings: { ...scope, workspaces: settings.workspaces } })
  assert.deepEqual(app.search('混合样本'), [])
})
test('用户仅修改 Markdown 标题也会使旧删除稿失效', async (t) => {
  const { app, write, scope } = projectNotes(t)
  await write('星湾', '原始记录')
  const [n] = app.search('原始记录')
  const path = join(scope.sources[0].path, app.read(n.id).path)
  const { id: draftId } = await app.propose('main', { kind: 'forget', noteId: n.id }, { text: '删除星湾' })
  writeFileSync(path, readFileSync(path, 'utf8').replace('# 星湾', '# 更名'))
  await assert.rejects(app.submit(draftId), /资料已变化/)
  assert.equal(app.read(n.id).title, '更名')
})

function goalFixture(options = {}) {
  const { open, transport, rows } = setup({ ...settings, mode: 'unrestricted', ...options })
  let goal
  const changes = []
  const agent = { status: 'idle', session: { id: 'a', header: {} }, inbox: { nextTurn: [], nextStep: [] } }
  const goals = {
    get: () => goal,
    create: (_, spec) => {
      changes.push('create')
      return (goal = {
        ...spec,
        id: 'g',
        revision: 1,
        phase: 'active',
        activation: 'armed',
        roundsStarted: 0,
        maxGoalRounds: spec.maxGoalRounds ?? 256,
      })
    },
    edit: (_, ref, spec) => {
      changes.push('edit')
      return (goal = { ...goal, ...spec, revision: ref.revision + 1 })
    },
    pause: (_, ref) => {
      changes.push('pause')
      return (goal = { ...goal, phase: 'paused', activation: 'disarmed', revision: ref.revision + 1 })
    },
    resume: (_, ref) => {
      changes.push('resume')
      return (goal = { ...goal, phase: 'active', activation: 'armed', revision: ref.revision + 1 })
    },
  }
  const api = new Delivery({
    get: (n) => (n === 'goals' ? goals : undefined),
    sessionController: {
      resolveAgent: async () => ({ agent }),
      state: async () => ({ pendingInput: agent.pending ?? [] }),
    },
    agents: { get: () => agent },
    agentPresets: { presetForSession: () => 'standard' },
    workingDirectory: { host: () => true },
  })
  transport.goal = api.goal.bind(api)
  transport.goalStall = (...args) => api.goalStall(...args)
  transport.goalWait = (...args) => api.goalWait(...args)
  const app = open()
  const run = async (text, action, objective) => {
    const turn = { text }
    await app.goal('main', turn, { action: 'get', sessionId: 'a' })
    return app.goal('main', turn, { action, sessionId: 'a', objective })
  }
  return { app, run, goals, changes, agent, rows, transport }
}
test('Goal 操作需要明确指令、管理授权、本轮读取与一致的版本', async () => {
  const { app, run, goals, changes } = goalFixture()
  const args = { action: 'create', sessionId: 'a', objective: '校对文档' }
  const turn = { text: '创建目标 校对文档' }
  await assert.rejects(app.goal('main', turn, args), /先.*查询/)
  await assert.rejects(run('能否创建目标 校对文档？', 'create', '校对文档'), /明确/)
  await assert.rejects(run('不要恢复目标', 'resume'), /明确/)
  await app.goal('main', turn, { action: 'get', sessionId: 'a' })
  goals.create(null, { objective: '用户目标' })
  await assert.rejects(app.goal('main', turn, args), /变化/)
  assert.deepEqual(changes, ['create'])
  const reader = goalFixture({ workspaces: [{ id: 'w1', read: true, deliver: false }] })
  await assert.rejects(reader.run('暂停目标', 'pause'), /管理/)
  await assert.rejects(app.goal('main', { text: '看目标' }, { action: 'get', sessionId: 'b' }), /阅读/)
  assert.deepEqual(reader.changes, [])
})
test('原生 Goal 能操作用户目标，暂停后编辑不恢复，进程重启不偷跑', async () => {
  const { app, run, goals, changes } = goalFixture()
  goals.create(null, { objective: '用户目标' })
  assert.equal((await run('请暂停用户创建的目标', 'pause')).goal.phase, 'paused')
  assert.equal((await run('修改目标 校对文档', 'edit', '校对文档')).goal.phase, 'paused')
  const receipt = await run('恢复目标', 'resume')
  assert.equal(receipt.goal.activation, 'armed')
  assert.equal((await app.tasks())[0].status, 'running')
  goals.get().activation = 'disarmed'
  await app.supervise(false)
  assert.match((await app.tasks())[0].detail, /未激活/)
  assert.deepEqual(changes, ['create', 'pause', 'edit', 'resume'])
})

test('目标预算到限只暂停本次创建的版本，停一次且用户插入时仅解除续行', async () => {
  for (const path of ['own', 'owner', 'changed', 'revoked', 'disabled']) {
    const { app, goals, agent, rows, changes, run } = goalFixture(
      path === 'disabled' ? { followUp: { automatic: 10, questions: 3, minutes: 0 } } : {},
    )
    const receipt = await run('创建目标：校对文档', 'create', '校对文档')
    const row = rows.get(receipt.taskId)
    if (path === 'disabled') assert.equal(row.goal.deadline, undefined)
    else row.goal.deadline = Date.now() - 1
    if (path === 'owner') {
      agent.status = 'running'
      agent.session.seq = 2
      agent.session.readEvents = async () => [
        { seq: 0, type: 'turn/start' },
        { seq: 1, type: 'user/message', data: { source: { kind: 'user' } } },
      ]
      goals.disarm = () => {
        changes.push('disarm')
        goals.get().activation = 'disarmed'
        return goals.get()
      }
    }
    if (path === 'changed') goals.edit(null, goals.get(), { objective: '已被接管' })
    if (path === 'revoked') await app.save({ settings: { ...settings, workspaces: [] }, revision: 1 })
    await app.tasks()
    assert.equal(changes.includes('pause'), false)
    await Promise.all([app.supervise(false), app.supervise(false)])
    await app.supervise(false)
    assert.deepEqual(
      changes,
      [
        'create',
        ...(path === 'own' ? ['pause'] : path === 'owner' ? ['disarm'] : path === 'changed' ? ['edit'] : []),
      ],
      path,
    )
    if (['owner', 'own'].includes(path)) assert.match((await app.tasks())[0].detail, /时限/)
  }
})

test('只向要求验证且缺依据的原会话补问，读取不发送，并发监督和重启不重发', async () => {
  for (const limit of [0, 1, 3]) {
    const { open, transport, rows } = setup({
      ...settings,
      mode: 'unrestricted',
      followUp: { automatic: 1, minutes: 60, questions: limit },
    })
    const app = open()
    const sent = []
    transport.send = async (request) => {
      const ref = { sessionId: 'a', messageId: 'm' + sent.length }
      await request.beforeSend(ref)
      request.onDispatch()
      sent.push(request)
      return ref
    }
    transport.inspect = async (_, messageId) => ({
      status: 'review',
      answered: true,
      ended: true,
      missingEvidence: true,
      detail: '请核对结果依据。已完成' + messageId,
    })
    const { taskId } = await app.propose(
      'main',
      { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '运行测试并给出验证结果' },
      { text: '请交办运行测试并给出验证结果' },
    )
    await app.tasks()
    assert.equal(sent.length, 1)
    await Promise.all([app.supervise(false), app.supervise(false)])
    const fresh = open()
    await fresh.supervise(false)
    await fresh.supervise(false)
    assert.equal(sent.length, limit ? 2 : 1)
    if (limit) {
      assert.equal(sent[1].afterMessageId, 'm0')
      assert.match(sent[1].message, /不要重新执行/)
      assert.equal(rows.get(taskId).follow.count, 1)
      assert.match(rows.get(taskId).detail, /上限/)
    }
    assert.equal((await fresh.tasks()).length, 1)
    assert.equal(rows.get(taskId).status, 'review')
  }
})
test('补证遇到重复结果或插话就停止，保留原始回执，授权变化也不再发', async () => {
  for (const reason of ['repeat', 'busy', 'siblingBusy', 'siblingPending', 'revoked', 'timeout', 'optout']) {
    const { open, rows, transport } = setup({ ...settings, mode: 'unrestricted' })
    const app = open()
    let count = 0
    transport.send = async (request) => {
      if (count && reason === 'busy') throw Error('有新输入')
      const ref = { sessionId: 'a', messageId: 'm' + count }
      await request.beforeSend(ref)
      request.onDispatch()
      count++
      return ref
    }
    transport.inspect = async () => ({
      status: 'review',
      answered: true,
      ended: true,
      missingEvidence: true,
      detail: '请核对结果依据。已完成，所有步骤均已执行',
    })
    const body = '运行测试并给出依据'
    const { taskId } = await app.propose(
      'main',
      { kind: 'task', workspaceId: 'w1', sessionId: 'a', body },
      { text: '交办' + body + (reason === 'optout' ? '，不要追问' : '') },
    )
    if (reason === 'revoked')
      await app.save({
        settings: { ...settings, workspaces: [{ id: 'w1', read: true, deliver: false }] },
        revision: 1,
      })
    if (reason.startsWith('sibling')) {
      const contains = transport.contains
      transport.contains = (w, id) => (w === 'w1' && id === 'sibling') || contains(w, id)
      transport.list = async () => ({
        ...directory,
        sessions: [
          ...directory.sessions,
          {
            id: 'sibling',
            workspaceId: 'w1',
            title: '并行',
            busy: reason === 'siblingBusy',
            assistant: false,
          },
        ],
      })
    }
    if (reason === 'siblingPending')
      rows.set('other', {
        ...rows.get(taskId),
        id: 'other',
        sessionId: 'sibling',
        follow: undefined,
        messageId: 'other',
      })
    if (reason === 'siblingPending') {
      const inspect = transport.inspect
      transport.inspect = async (sid) =>
        sid === 'sibling' ? { status: 'pending', detail: '正在投递' } : inspect()
    }
    if (reason === 'timeout') rows.get(taskId).follow.deadline = Date.now() - 10
    for (let i = 0; i < 4; i++) await app.supervise(false)
    assert.equal(count, reason === 'repeat' ? 2 : 1, reason)
    assert.equal(rows.get(taskId).status, 'review')
    assert.match(rows.get(taskId).detail, /已完成/)
    if (reason === 'repeat') assert.match(rows.get(taskId).detail, /进展/)
  }
})

test('工作区可默认持续推进，单次交办优先，未开启不改变原行为', async () => {
  for (const mode of [
    'default',
    '这次只做一次',
    '这次只跑一次',
    '这次只做一遍',
    '无需持续推进',
    '不需要持续推进',
    'normal',
  ]) {
    const { app, changes, rows, transport } = goalFixture({
      workspaces: [{ id: 'w1', read: true, deliver: true, continuous: mode !== 'normal' }],
    })
    const sent = []
    transport.send = async (request) => {
      const ref = { sessionId: 'a', messageId: 'direct' }
      await request.beforeSend(ref)
      request.onDispatch()
      sent.push(request)
      return ref
    }
    const body = '整理新文档'
    const result = await app.propose(
      'main',
      { kind: 'task', workspaceId: 'w1', sessionId: 'a', body },
      { text: '交办' + body + (['normal', 'default'].includes(mode) ? '' : '，' + mode) },
    )
    assert(result.executed)
    assert.equal(!!rows.get(result.taskId).goal, mode === 'default')
    assert.equal(changes.length, mode === 'default' ? 1 : 0)
    assert.equal(sent.length, mode === 'default' ? 0 : 1)
  }
})

test('查询曾创建的目标不会触发创建，否定和保留限制不可被目标正文截掉', async () => {
  for (const [text, objective] of [
    ['看看之前创建的目标 校样', '校样'],
    ['请不要启动目标 校样', '校样'],
    ['创建目标：校样，不要发布', '校样'],
  ]) {
    const { run, changes } = goalFixture()
    await assert.rejects(run(text, 'create', objective), /明确|原话|限制/)
    assert.deepEqual(changes, [])
  }
})
test('撤销再授权后不向旧任务补发，恢复设置不产生模型调用', async () => {
  const config = { ...settings, mode: 'unrestricted' }
  const { transport, open } = setup(config)
  const app = open()
  let sent = 0
  transport.send = async (request) => {
    const ref = { sessionId: 'a', messageId: 'm' + sent++ }
    await request.beforeSend(ref)
    request.onDispatch()
    return ref
  }
  transport.inspect = async () => ({
    status: 'review',
    answered: true,
    ended: true,
    missingEvidence: true,
    detail: '已完成',
  })
  await app.propose(
    'main',
    { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '核对测试依据' },
    { text: '请交办核对测试依据' },
  )
  await app.save({ revision: 1, settings: { ...config, workspaces: [] } })
  await app.save({ revision: 2, settings: config })
  await open().supervise(false)
  assert.equal(sent, 1)
})
test('同工作区并发创建 Goal 与交办共用投递锁', async () => {
  const { app, transport, run } = goalFixture()
  const ready = Promise.withResolvers()
  const done = Promise.withResolvers()
  transport.send = async (request) => {
    ready.resolve()
    await done.promise
    const ref = { sessionId: 'a', messageId: 'm' }
    await request.beforeSend(ref)
    request.onDispatch()
    return ref
  }
  const first = app.propose(
    'main',
    { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '检查文档' },
    { text: '交办检查文档' },
  )
  await ready.promise
  try {
    await assert.rejects(run('创建目标：检查文档', 'create', '检查文档'), /投递/)
  } finally {
    done.resolve()
    await first
  }
})

test('原生目标受阻、替换或完成均停止续催，保留原因及验收边界', async () => {
  for (const state of ['blocked', 'swapped', 'complete']) {
    const { app, run, changes, goals } = goalFixture()
    await run('创建目标：检查文档', 'create', '检查文档')
    const current = goals.get()
    if (state === 'swapped') current.id = 'other'
    else
      Object.assign(current, {
        phase: state,
        revision: current.revision + 1,
        activation: 'disarmed',
        roundsStarted: 2,
        blockedReason: state === 'blocked' ? { code: 'input', message: '等待用户补充文档' } : undefined,
      })
    await app.supervise(false)
    const [result] = await app.tasks()
    assert.equal(result.status, state === 'complete' ? 'completed' : 'review')
    assert.match(
      result.detail,
      state === 'complete' ? /未独立验收/ : state === 'blocked' ? /等待用户补充文档/ : /替换/,
    )
    assert.equal(app.watching(), false)
    assert.deepEqual(changes, ['create'])
  }
})

test('原生目标不能误把编辑正文当作恢复，不能丢失转交限制', async () => {
  const { run, changes, goals } = goalFixture()
  await assert.rejects(run('创建目标：请别重启服务，只核对状态', 'create', '重启服务'), /原话|限制/)
  await assert.rejects(run('创建目标：整理报表，请勿发布', 'create', '整理报表'), /原话|限制/)
  await assert.rejects(run('创建目标：核对日期和项目名', 'create', '核对日期'), /原话|限制/)
  assert.equal(
    (await run('创建目标：「请别重启服务，只核对状态」', 'create', '请别重启服务，只核对状态')).goal.phase,
    'active',
  )
  await run('暂停目标', 'pause')
  await assert.rejects(run('修改目标为继续校对文档', 'resume'), /明确/)
  await assert.rejects(run('恢复目标：先不要恢复', 'resume'), /明确/)
  assert.equal(goals.get().phase, 'paused')
  assert.deepEqual(changes, ['create', 'pause'])
  assert.equal((await run('修改目标为继续校对文档', 'edit', '继续校对文档')).goal.phase, 'paused')
  assert.equal(
    (await run('恢复目标。只恢复，不再发任何交办，到限时主动通知我。', 'resume')).goal.phase,
    'active',
  )
})

test('助理模式按真实目标核对恢复权限，不相信额外传入的目标文本', async () => {
  const { goals, run } = goalFixture({ mode: 'assistant' })
  goals.create(null, { objective: '删除数据并重启服务' })
  goals.pause(null, goals.get())
  await assert.rejects(run('恢复目标', 'resume'), /敏感/)
  await assert.rejects(run('恢复目标', 'resume', '校对文档'), /敏感/)
  assert.equal(goals.get().phase, 'paused')
})

test('助理不能向和指定工作区不一致的会话设置目标', async () => {
  for (const mode of ['assistant', 'unrestricted']) {
    const { run, changes } = goalFixture({ mode })
    await assert.rejects(run('给私人工作区的私聊会话创建目标：校对文档', 'create', '校对文档'), /目标.*不符/)
    assert.deepEqual(changes, [])
    assert.equal(
      (await run('给项目甲的测试会话创建目标：校对文档', 'create', '校对文档')).goal.activation,
      'armed',
    )
  }
})

test('跟踪登记失败时只解除刚授予的目标续行，用户后来改过的目标不受影响', async () => {
  for (const changed of [false, true]) {
    const { goals, run, rows } = goalFixture()
    goals.disarm = () => {
      goals.get().activation = 'disarmed'
      return goals.get()
    }
    rows.set = () => {
      if (changed) goals.edit(null, goals.get(), { objective: '新的用户目标' })
      throw Error('存储失败')
    }
    await assert.rejects(
      run('创建目标：校对文档', 'create', '校对文档'),
      changed ? /目标已变更|无法解除/ : /已解除/,
    )
    assert.equal(goals.get().activation, changed ? 'armed' : 'disarmed')
  }
})

test('工作区默认目标也不能截掉否定词后激活', async () => {
  for (const text of ['交办请别重启服务，只检查状态', '交办请勿重启服务']) {
    const { app, changes } = goalFixture({
      workspaces: [{ id: 'w1', read: true, deliver: true, continuous: true }],
    })
    const result = await app
      .propose('main', { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '重启服务' }, { text })
      .catch((e) => ({ error: e.message }))
    assert.deepEqual(changes, [])
    assert(!result.executed)
    assert.match(result.error ?? result.notice, /原话|限制|核对|确认/)
  }
})

test('本次目标的时间和原生轮数仅取自本轮前缀，编辑不会重置时限', async () => {
  const { app, run, goals } = goalFixture()
  const now = Date.now()
  const ref = await run('【预算：15分钟，3轮】创建目标：校对文档', 'create', '校对文档')
  assert.equal(goals.get().maxGoalRounds, 3)
  assert(ref.deadline >= now + 900000 && ref.deadline <= Date.now() + 900000)
  await run('修改目标为校对第二版', 'edit', '校对第二版')
  assert.equal((await app.tasks())[0].goal.deadline, ref.deadline)
  const second = goalFixture()
  const body = '解释【预算 1分钟 3轮】的用法'
  await second.run('创建目标：' + body, 'create', body)
  assert.equal(second.goals.get().maxGoalRounds, 256)
})
test('预算格式、类型或范围不符时不激活目标，也不接受模型自填轮数', async () => {
  const { app, run, changes } = goalFixture()
  for (const prefix of [
    '【预算 0轮】',
    '【预算 10081分钟】',
    '【预算 自动交办2次】',
    '【预算 明天】',
    '【预算 2轮】【预算 1轮】',
  ]) {
    await assert.rejects(run(prefix + '创建目标：校对文档', 'create', '校对文档'), /预算/)
  }
  await assert.rejects(
    app.goal(
      'main',
      { text: '创建目标：校对文档' },
      { sessionId: 'a', action: 'create', objective: '校对文档', maxGoalRounds: 20 },
    ),
    /maxGoalRounds/,
  )
  assert.deepEqual(changes, [])
})

test('普通交办预算经草稿和重启保留，自动交办0次禁止补问，模型参数不能覆盖', async () => {
  for (const cap of [0, 1]) {
    const { open, transport, rows } = setup({ ...settings, mode: 'unrestricted' })
    const app = open()
    const body = '整理报告并附验证依据'
    const { id } = await app.propose(
      'main',
      { kind: 'task', workspaceId: 'w1', sessionId: 'a', body, budget: { automatic: 2 } },
      { text: '【预算 10分钟 自动交办' + cap + '次】起草交办' + body },
    )
    assert(id)
    const sent = []
    transport.send = async (req) => {
      const ref = { sessionId: 'a', messageId: 'm' + sent.length }
      await req.beforeSend(ref)
      req.onDispatch()
      sent.push(req)
      return ref
    }
    transport.inspect = async (_, mid) => ({
      status: 'review',
      ended: true,
      answered: true,
      missingEvidence: true,
      detail: '新增报告已完成' + mid,
    })
    const now = Date.now()
    await open().submit(id)
    await open().supervise(false)
    await open().supervise(false)
    const task = rows.get(id)
    assert.equal(sent.length, 1 + cap)
    assert.equal(task.follow.count, cap)
    assert(task.follow.deadline >= now + 600000 && task.follow.deadline <= Date.now() + 600000)
    assert.match(task.detail, /上限/)
  }
})
test('原生轮数不转换成普通交办，预算前缀不能绕过原文限制', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  const spec = { kind: 'task', workspaceId: 'w1', sessionId: 'a', body: '整理报告并验证' }
  transport.send = async () => assert.fail('不应投递')
  await assert.rejects(app.propose('main', spec, { text: '【预算 2轮】交办整理报告并验证' }), /预算/)
  const draft = await app.propose('main', spec, {
    text: '【预算 10分钟】交办任务原文「整理报告并验证，不许部署」',
  })
  assert.equal(draft.executed, false)
})

test('等待输入满15分钟后标明原因，重载和已读不重复回传，继续执行后清除计时', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000000 })
  const { open, rows, transport } = setup({ ...settings, mode: 'unrestricted', reportMode: 'board' })
  rows.set('slow', {
    kind: 'task',
    id: 'slow',
    callerId: 'main',
    title: '等待示例',
    sessionId: 'a',
    workspaceId: 'w1',
    messageId: 'one',
    status: 'running',
    detail: '处理中',
    updatedAt: 0,
    reportMode: 'board',
  })
  const wait = async () => ({ status: 'blocked', waiting: true, detail: '目标会话正在等待用户审批' })
  transport.inspect = wait
  const first = (await open().tasks())[0]
  const read = { ...rows.get('slow'), seen: first.receipt }
  rows.set('slow', read)
  t.mock.timers.tick(899999)
  assert.doesNotMatch((await open().tasks())[0].detail, /15 分钟/)
  t.mock.timers.tick(1)
  const late = (await open().tasks())[0]
  assert.match(late.detail, /审批.*15 分钟/)
  assert.equal(late.receipt, first.receipt)
  assert.equal(late.seen, first.receipt)
  assert.deepEqual(rows.get('slow'), read)
  transport.inspect = async () => ({ status: 'running', detail: '继续执行' })
  assert.equal((await open().tasks())[0].waitingSince, undefined)
  transport.inspect = wait
  assert.doesNotMatch((await open().tasks())[0].detail, /15 分钟/)
})

function goalRound(round, text = '暂无进展，缺少输入。') {
  return [
    { type: 'turn/start', data: { turn: round } },
    {
      type: 'user/message',
      data: { id: 'g' + round, source: { kind: 'goal', goalId: 'g', revision: 1, round } },
    },
    { type: 'assistant/message', data: { message: { content: [{ type: 'text', text }] } } },
    { type: 'turn/end', data: { reason: { kind: 'completed' } } },
  ]
}
function goalEvents(agent, events) {
  agent.session.seq = events.length
  agent.session.readEvents = async (from, to) => events.slice(from, to)
}
test('仅同版本连续三轮明确报告无进展才暂停，读看板不触发，后续活动和用户接管使证据失效', async () => {
  for (const path of [
    'idle',
    'next',
    'changed',
    'working',
    'mixed',
    'tool',
    'gap',
    'short',
    'partial',
    'race',
    'positive',
    'taken',
    'revoked',
  ]) {
    const { app, agent, changes, goals, run } = goalFixture()
    await run('创建目标：校对文档', 'create', '校对文档')
    const current = goals.get()
    const rounds = [1, 2, 3].map((i) => goalRound(i, path === 'positive' ? '已整理报告。' : undefined))
    current.roundsStarted = 3
    if (path === 'changed') rounds[1][1].data.source.revision = 2
    if (path === 'working') rounds[2] = goalRound(3, '已取得原文。')
    if (path === 'mixed') rounds[2].splice(2, 0, { type: 'user/message', data: { source: { kind: 'user' } } })
    if (path === 'tool') rounds[2].splice(2, 0, { type: 'tool/call', data: { name: 'read' } })
    if (path === 'gap') rounds[1][1].data.source.round = 1
    if (path === 'short') rounds.shift()
    if (path === 'partial') rounds[0].shift()
    if (path === 'next' || path === 'taken') {
      agent.status = 'running'
      current.roundsStarted = 4
      const next = goalRound(4).slice(0, 2)
      if (path === 'taken') next[1].data.source = { kind: 'user' }
      rounds.push(next)
    }
    goalEvents(agent, rounds.flat())
    if (path === 'revoked') await app.save({ settings: { ...settings, workspaces: [] }, revision: 1 })
    if (path === 'race')
      agent.session.readEvents = async () => {
        agent.session.seq++
        return rounds.flat()
      }
    await app.tasks()
    assert.deepEqual(changes, ['create'])
    await Promise.all([app.supervise(false), app.supervise(false)])
    await app.supervise(false)
    if (['idle', 'next'].includes(path)) {
      assert.deepEqual(changes, ['create', 'pause'], path)
      const [task] = await app.tasks()
      assert.equal(task.status, 'review')
      assert.match(task.detail, /连续 3 轮.*进展.*暂停/)
    } else assert.deepEqual(changes, ['create'], path)
  }
})
test('原生目标凭实际轮次识别等待审批，用户插入的其他轮次不归到目标', async () => {
  const { run, goals, app, agent } = goalFixture()
  await run('创建目标：校对文档', 'create', '校对文档')
  agent.status = 'running'
  agent.pending = ['approval']
  goals.get().roundsStarted = 1
  const events = goalRound(1).slice(0, 2)
  goalEvents(agent, events)
  const [task] = await app.tasks()
  assert.equal(task.status, 'blocked')
  assert.match(task.detail, /审批/)
  events[1].data.source = { kind: 'user' }
  assert.equal((await app.tasks())[0].status, 'running')
})
test('原生目标出现明确额度故障则停止续行，保留错误分类，不泄露错误原文', async () => {
  const { run, goals, app, agent, changes } = goalFixture()
  await run('创建目标：校对文档', 'create', '校对文档')
  goals.get().roundsStarted = 1
  const events = goalRound(1)
  events.at(-1).data.reason = { kind: 'error', error: { code: 'QUOTA', message: '不可泄露' } }
  goalEvents(agent, events)
  await app.supervise(false)
  assert.deepEqual(changes, ['create', 'pause'])
  const [task] = await app.tasks()
  assert.match(task.detail, /额度/)
  assert.doesNotMatch(task.detail, /不可泄露/)
})

test('宿主遇到账户错误已解除续行时仍解释原因，不能重新激活或声称助理暂停', async () => {
  const { run, goals, app, agent, changes } = goalFixture()
  await run('创建目标：校对文档', 'create', '校对文档')
  Object.assign(goals.get(), { activation: 'disarmed', roundsStarted: 1 })
  const events = goalRound(1)
  events.at(-1).data.reason = { kind: 'error', error: { code: 'ACCOUNT_QUOTA' } }
  goalEvents(agent, events)
  await app.supervise(false)
  assert.deepEqual(changes, ['create'])
  const [task] = await app.tasks()
  assert.match(task.detail, /额度/)
  assert.match(task.detail, /未激活/)
  assert.doesNotMatch(task.detail, /助理已暂停/)
})

const quietHours = { start: '22:00', end: '07:30', failures: true, decisions: true }
test('跨午夜免打扰保留状态和回执，重启后同一发起助理只收一批，结束边界可发送', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 23, 23, 58).getTime() })
  const { open, transport } = setup({
    ...settings,
    reportMode: 'active',
    quietHours,
    workspaces: [...settings.workspaces, { id: 'w2', read: true, deliver: true }],
  })
  transport.send = async ({ sessionId, beforeSend }) => beforeSend({ sessionId, messageId: 'm' + sessionId })
  transport.inspect = async () => ({ status: 'completed', detail: '已完成核实，10 项测试通过' })
  const calls = []
  transport.prepareReport = async (caller, sender, n) => ({
    id: 'wake',
    after: 1,
    send: () => {
      calls.push([caller, n])
      return true
    },
  })
  transport.reportOutcome = async () => 'spoken'
  const app = open()
  for (const [workspaceId, sessionId] of [
    ['w1', 'a'],
    ['w2', 'b'],
  ]) {
    await app.submit(
      (await app.propose('main', { kind: 'task', workspaceId, sessionId, body: '检查文件' })).id,
    )
    await app.supervise()
    t.mock.timers.tick(120000)
  }
  assert.deepEqual(calls, [])
  const fresh = open()
  const release = new Date(2026, 11, 24, 7, 30).getTime()
  assert.equal(fresh.nextReportTime(), release)
  assert((await fresh.snapshot()).tasks.every((t) => t.status === 'completed' && t.remindAt === release))
  t.mock.timers.tick(release - Date.now() - 1)
  await fresh.supervise()
  assert.deepEqual(calls, [])
  t.mock.timers.tick(1)
  await Promise.all([fresh.supervise(), fresh.supervise()])
  await open().supervise()
  assert.deepEqual(calls, [['main', 2]])
})

test('免打扰只放行启用的紧急类型，紧急批次不夹带被延迟的回执和标题', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 24, 10).getTime() })
  for (const [status, failures, decisions, expected] of [
    ['failed', true, false, 1],
    ['failed', false, true, 0],
    ['blocked', true, false, 0],
    ['blocked', false, true, 1],
    ['cancelled', true, true, 0],
    ['review', false, true, 1],
  ]) {
    const { app, transport, a, b } = multiWorkspace({
      reportMode: 'active',
      quietHours: { start: '10:00', end: '12:30', failures, decisions },
    })
    const batches = []
    transport.prepareReport = async (caller, sender, n) => ({
      id: 'wake',
      after: 0,
      send: () => {
        batches.push([sender, n])
        return true
      },
    })
    transport.inspect = async (id) =>
      id === 'a' ? { status, detail: '异常' } : { status: 'completed', detail: '普通结果' }
    for (const target of [a, b]) await app.propose('main', target, { text: '交办' + target.body })
    await app.supervise()
    assert.equal(batches.length, expected, status)
    if (expected) assert.deepEqual(batches, [['a', 1]])
  }
  const { app, transport, a, b } = multiWorkspace({
    reportMode: 'active',
    quietHours: { start: '10:00', end: '12:30', failures: true, decisions: false },
  })
  transport.prepareReport = async () => ({ id: 'wake', after: 0, send: () => true })
  transport.inspect = async (id) => ({ status: id === 'a' ? 'failed' : 'blocked', detail: '异常' })
  for (const target of [a, b]) await app.propose('main', target, { text: '交办' + target.body })
  await app.supervise()
  assert(!app.reportContext('main', 'wake', 'a').includes(b.body))
})

test('定期汇报按宿主星期与时间合并，异常先报且不提前带走普通结果', async (t) => {
  const start = new Date(2026, 11, 24, 9)
  t.mock.timers.enable({ apis: ['Date'], now: start.getTime() })
  for (const [day, days] of [
    [undefined, 1],
    [start.getDay(), 7],
    [0, 3],
  ]) {
    const { app, transport, a, b } = multiWorkspace()
    const config = {
      ...settings,
      mode: 'unrestricted',
      reportMode: 'digest',
      digest: { time: '09:00', day },
      workspaces: [...settings.workspaces, { id: 'w2', read: true, deliver: true }],
    }
    await app.save({ settings: config, revision: 1 })
    const calls = []
    transport.prepareReport = async (caller, sender, n) => ({
      id: 'wake' + sender,
      after: 0,
      send: () => {
        calls.push([sender, n])
        return true
      },
    })
    transport.reportOutcome = async () => 'spoken'
    transport.inspect = async (id) => ({ status: id === 'b' ? 'blocked' : 'completed', detail: '检查结果' })
    for (const target of [a, b]) await app.propose('main', target, { text: '交办' + target.body })
    await app.supervise()
    assert.deepEqual(calls, [['b', 1]])
    const due = new Date(2026, 11, 24 + days, 9).getTime()
    assert.equal(app.nextReportTime(), due)
    t.mock.timers.setTime(due - 1)
    await app.supervise()
    assert.deepEqual(calls, [['b', 1]])
    t.mock.timers.tick(1)
    await app.supervise()
    await app.supervise()
    assert.deepEqual(calls, [
      ['b', 1],
      ['a', 1],
    ])
    t.mock.timers.setTime(start.getTime())
  }
})
test('免打扰中已读或撤权后不补发，准备汇报期间启用免打扰可延后', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 24, 23).getTime() })
  const config = { ...settings, reportMode: 'active', reportDelay: 0 }
  for (const path of ['ack', 'revoke', 'release']) {
    const { app, transport, ref } = await returnedTask(config)
    let sends = 0
    transport.prepareReport = async () => {
      await app.save({ revision: 1, settings: { ...config, quietHours } })
      return {
        id: 'wait',
        after: 1,
        send: () => {
          sends++
          return true
        },
      }
    }
    await app.supervise()
    assert.equal(sends, 0)
    assert.equal(app.nextReportTime(), new Date(2026, 11, 25, 7, 30).getTime())
    if (path === 'ack') await app.ack(ref)
    if (path === 'revoke') await app.save({ revision: 2, settings: { ...config, workspaces: [] } })
    if (path === 'release') await app.save({ revision: 2, settings: config })
    transport.prepareReport = async () => ({
      id: 'wake',
      after: 1,
      send: () => {
        sends++
        return true
      },
    })
    await app.supervise()
    assert.equal(sends, path === 'release' ? 1 : 0)
    assert.equal(app.nextReportTime(), Infinity)
  }
  const { app } = await returnedTask()
  await assert.rejects(
    app.save({ revision: 1, settings: { ...config, quietHours: { ...quietHours, end: '22:00' } } }),
    /不能相同/,
  )
})
test('原生面板只包含发起或接收的可读交办，已读、隐藏、撤权同步移除', async () => {
  const { app, transport, a, b } = multiWorkspace({ reportMode: 'board' })
  transport.inspect = async () => ({ status: 'completed', detail: '检查通过' })
  for (const target of [a, b]) await app.propose('main', target, { text: '交办' + target.body })
  const panel = async (id) =>
    (await app.monitor(true, id)).tasks
      .filter((t) => t.panelTarget)
      .map((t) => t.panelTarget)
      .sort()
  assert.deepEqual(await panel('main'), ['测试', '私聊'])
  assert.deepEqual(await panel('a'), ['测试'])
  assert.deepEqual(await panel('b'), ['私聊'])
  assert.deepEqual(await panel('other'), [])
  const [task] = (await app.tasks()).filter((t) => t.sessionId === 'a')
  await app.setHidden({ taskId: task.id, hidden: true })
  assert.deepEqual(await panel('a'), [])
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  assert.deepEqual(await panel('main'), [])
  const { app: second, ref } = await returnedTask()
  assert.equal((await second.monitor(false, 'main')).tasks[0].panelTarget, '测试')
  await second.ack(ref)
  assert.equal((await second.monitor(false, 'main')).tasks.length, 0)
})

test('定期汇报落在免打扰内，同批两项到点只唤醒一次，看板自动收起不丢未读汇报', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 24, 20).getTime() })
  const { app, transport, a, b } = multiWorkspace({
    reportMode: 'digest',
    digest: { time: '23:00' },
    quietHours,
  })
  const batches = []
  transport.prepareReport = async (caller, sender, n) => ({
    id: 'daily',
    after: 0,
    send: () => {
      batches.push(n)
      return true
    },
  })
  transport.inspect = async () => ({ status: 'completed', detail: '已核实' })
  transport.reportOutcome = async () => 'spoken'
  for (const target of [a, b]) await app.propose('main', target, { text: '交办' + target.body })
  await app.supervise()
  const due = new Date(2026, 11, 25, 7, 30).getTime()
  assert.equal(app.nextReportTime(), due)
  t.mock.timers.setTime(new Date(2026, 11, 24, 23).getTime())
  assert.equal((await app.monitor(false, 'main')).tasks.length, 0)
  await app.supervise()
  assert.deepEqual(batches, [])
  t.mock.timers.setTime(due)
  await app.supervise()
  await app.supervise()
  assert.deepEqual(batches, [2])
  assert.equal(app.nextReportTime(), Infinity)
})

test('会话归档逐项跳过运行和残留消息，恢复只改可见性，清队列核对上批原件', async () => {
  const { transport, open } = setup({ ...settings, mode: 'unrestricted' })
  const app = open(),
    archived = new Set(),
    removed = []
  transport.contains = (_, id, hidden = false) => hidden === archived.has(id)
  let queue = [{ id: 'old', text: '旧指令', stamp: 'v1' }]
  transport.list = async () => ({
    ...directory,
    sessions: ['a', 'cold', 'busy'].map((id) => ({
      id,
      title: id,
      workspaceId: 'w1',
      archived: archived.has(id),
    })),
  })
  transport.sessionQueue = async (id) => ({ busy: id === 'busy', queue: id === 'cold' ? queue : [] })
  transport.archive = async (id, restore) => (restore ? archived.delete(id) : archived.add(id))
  transport.removeQueued = async (id, key) => {
    removed.push(key)
    queue = queue.filter((q) => q.id !== key)
  }
  const call = (turn, action, sessionIds, itemIds) =>
    app.manageSessions(turn, { action, workspaceId: 'w1', sessionIds, itemIds })
  const turn = { text: '归档项目甲的会话' }
  await assert.rejects(call(turn, 'archive', 'a'))
  await call(turn, 'list')
  const results = await call(turn, 'archive', 'a,cold,busy')
  assert.deepEqual(
    results.map((r) => r.executed),
    [true, false, false],
  )
  assert.deepEqual([...archived], ['a'])
  assert.deepEqual(removed, [])
  const next = { text: '把刚才那批过期指令清掉，再归档' }
  await app.command('main', next, turn)
  queue.push({ id: 'new', text: '追加', stamp: 'v2' })
  await call(next, 'list')
  assert.equal((await call(next, 'remove', 'cold', 'new'))[0].executed, false)
  assert.equal((await call(next, 'remove', 'cold', 'old'))[0].executed, true)
  assert.equal((await call(next, 'archive', 'cold'))[0].executed, false)
  assert.deepEqual(removed, ['old'])
  const restore = { text: '取消归档会话 a' }
  await call(restore, 'list')
  await call(restore, 'restore', 'a')
  assert.equal(archived.size, 0)
})

test('会话归档只接受明确指令与管理权限，拒绝撤权、转述、查询和越权清队列', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  transport.sessionQueue = async () => ({ busy: false, queue: [] })
  let writes = 0
  transport.archive = transport.removeQueued = async () => writes++
  const list = (turn) => app.manageSessions(turn, { workspaceId: 'w1', action: 'list' })
  const archive = (turn) =>
    app.manageSessions(turn, { workspaceId: 'w1', action: 'archive', sessionIds: 'a' })
  for (const text of [
    '可以归档吗',
    '不用归档',
    '告诉它归档会话',
    '只查询归档状态',
    '取消归档',
    '归档任务卡片',
    '别归档会话',
  ]) {
    const turn = { text }
    await list(turn)
    await assert.rejects(archive(turn))
  }
  const turn = { text: '归档会话' }
  await list(turn)
  await assert.rejects(app.manageSessions(turn, { workspaceId: 'w2', action: 'list' }))
  await assert.rejects(
    app.manageSessions(turn, { workspaceId: 'w1', action: 'remove', sessionIds: 'a', itemIds: 'old' }),
  )
  await app.save({
    revision: 1,
    settings: { ...settings, mode: 'unrestricted', workspaces: [{ id: 'w1', read: true, deliver: false }] },
  })
  await assert.rejects(archive(turn))
  assert.equal(writes, 0)
})

test('会话归档读取离线两类排队，按原生接口精确移除，缺少投影不能当空队列', async () => {
  const inbox = {
    'next-turn': [{ id: 'x', content: [{ type: 'text', text: '第一条' }] }],
    'next-step': [{ id: 'y', content: [{ type: 'text', text: '第二条' }] }],
  }
  let request
  const ctrl = {
    state: async () => ({ running: false, pendingInput: [], queue: null }),
    projections: async () => ({ kind: 'sequenced', values: { inbox } }),
    updateQueue: async (req) => {
      request = req
    },
  }
  const t = new Delivery({ sessionController: ctrl })
  assert.deepEqual(
    (await t.sessionQueue('s')).queue.map((q) => q.text),
    ['第一条', '第二条'],
  )
  await t.removeQueued('s', 'y')
  assert.deepEqual(request, { sessionId: 's', itemId: 'y', action: { kind: 'remove' } })
  delete inbox['next-step']
  await assert.rejects(t.sessionQueue('s'), /离线队列/)
})

const patrol = {
  time: '09:00',
  everyDays: 1,
  staleDays: 7,
  forgottenDays: 3,
  dueHours: 24,
  repeatDays: 3,
  exclude: ['w2'],
  nudge: false,
}
const patrolSettings = {
  ...settings,
  mode: 'unrestricted',
  patrol,
  workspaces: [...settings.workspaces, { id: 'w2', read: true, deliver: true }],
}
const today = new Date(2026, 11, 24, 9).getTime(),
  day = 86400000
function patrolHost(saved = patrolSettings) {
  const { rows, open, transport } = setup(saved)
  const calls = [],
    reads = []
  const messages = ['过几天得研究一下 NAS 备份', '有空也许想看看星图', '明天 08:00 前提交日报']
  const status = {
    running: false,
    pending: [],
    instructions: messages.map((text, i) => ({ text, seq: i + 1, time: today - (i === 2 ? 0 : 4 * day) })),
    lastActivity: today,
  }
  transport.list = async () => ({
    ...directory,
    sessions: directory.sessions.map((s) => ({ ...s, updatedAt: today })),
  })
  transport.status = async (id) => {
    reads.push(id)
    return status
  }
  const generate = async (facts, purpose) => {
    calls.push({ facts, purpose })
    return '{"items":[{"index":0,"summary":"检查备份策略"}]}'
  }
  return { app: open(undefined, generate), rows, open, transport, calls, reads, status }
}

test('巡查只取可读且未排除的变化，明确计划、建议和临期分开，一次合并评估，重启后不重读', async () => {
  const { app, open, calls, reads } = patrolHost()
  await app.patrol(new Date(today))
  assert.deepEqual(reads, ['a'])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].purpose, 'patrol')
  const items = app.reminders(today)
  assert.deepEqual(items.map((i) => i.type).sort(), ['临期', '建议', '计划'])
  assert(items.some((i) => i.summary === '检查备份策略'))
  await open().patrol(new Date(today + day))
  assert.deepEqual(reads, ['a'])
  await app.patrol(new Date(today + day), true)
  assert.deepEqual(reads, ['a', 'a'])
  assert.equal(calls.length, 2)
})

test('巡查免打扰、重复间隔、延后和静音，排除和撤权清理本地摘要', async () => {
  const { app, rows, open } = patrolHost({
    ...patrolSettings,
    quietHours: { start: '23:00', end: '10:00', failures: false, decisions: false },
  })
  await app.patrol(new Date(today), true)
  assert.equal(app.reminders(today, true).length, 0)
  const at = today + 3600000
  await app.patrol(new Date(at))
  const items = app.reminders(at, true)
  assert.equal(items.length, 2)
  await app.reminder({ id: items[0].id, action: 'snooze' }, at)
  await app.reminder({ id: items[1].id, action: 'mute' }, at)
  assert.equal(open().reminders(at, true).length, 0)
  await app.patrol(new Date(at + day))
  assert.equal(app.reminders(at + day, true).length, 1)
  await app.patrol(new Date(at + 2 * day))
  assert.equal(app.reminders(at + 2 * day, true).length, 0)
  await app.save({ revision: 1, settings: { ...patrolSettings, workspaces: [] } })
  assert.equal(app.reminders(at + 2 * day).length, 0)
  assert(!JSON.stringify(rows.get('patrol') ?? {}).includes('备份'))
})

test('巡查不读禁用范围，异常及时出现，模型失败保留事实，撤权中途丢弃结果', async () => {
  const { app, open, reads, rows, transport, status } = patrolHost()
  status.pending = [{ id: 'p' }]
  const unavailable = open(undefined, async () => {
    throw Error('offline')
  })
  await unavailable.patrol(new Date(today), true)
  assert(unavailable.reminders(today, true).some((i) => i.type === '受阻'))
  assert((await unavailable.snapshot()).patrol.failed)
  const delayed = open(undefined, async () => {
    await app.save({ revision: 1, settings })
    return '{"items":[{"index":0,"summary":"过期内容"}]}'
  })
  await delayed.patrol(new Date(today), true)
  assert.equal(delayed.reminders(today).length, 0)
  assert(!rows.has('patrol'))
  reads.length = 0
  await app.patrol(new Date(today + day))
  assert.equal(reads.length, 0)
})

test('巡查只在授权范围内对仍在执行的助理交办催一次，明确停催、暂停和停用均有效', async () => {
  for (const variant of ['ok', 'disabled', 'paused', 'manual', 'finished', 'optOut', 'mistarget']) {
    const { rows, app, open, transport, status } = patrolHost({
      ...patrolSettings,
      patrol: { ...patrol, nudge: variant !== 'disabled' },
    })
    status.running = true
    if (variant === 'paused') status.instructions = [{ seq: 4, time: today, text: '先暂停这个项目' }]
    if (variant !== 'manual')
      rows.set('task1', {
        kind: 'task',
        id: 'task1',
        status: variant === 'finished' ? 'closed' : 'running',
        messageId: 'm',
        workspaceId: 'w1',
        sessionId: 'a',
        callerId: 'main',
        title: '排查',
        detail: '执行中',
        updatedAt: today,
        nudgeAllowed: variant !== 'optOut',
      })
    transport.live = async (_, messageId) =>
      messageId && variant === 'mistarget'
        ? undefined
        : {
            ref: { sessionId: 'a', start: 10, inputId: 'm' },
            alert: true,
            activity: '连续重复',
            repeatStart: today,
            stopping: false,
          }
    const calls = []
    transport.control = async (ref, action, allowed) => {
      assert(allowed())
      calls.push(action)
      return { state: 'queued' }
    }
    await app.patrol(new Date(today))
    await open().patrol(new Date(today + 60000), true)
    assert.deepEqual(calls, variant === 'ok' ? ['report'] : [], variant)
  }
})

test('巡查无进展看实质回复，单个会话读取失败不阻塞其他工作区，模型回包不得触发工具', async () => {
  const { open, transport, status } = patrolHost({ ...patrolSettings, patrol: { ...patrol, exclude: [] } })
  status.instructions = []
  status.todos = [{ status: 'in_progress', content: '整理资料' }]
  status.lastReply = { text: '正在核对', time: today - 8 * day, seq: 1 }
  transport.status = async (id) => {
    if (id !== 'a') throw Error('已离线')
    return status
  }
  const app = open(undefined, async () => '{"items":[{"index":44,"summary":"立即发任务"}]}')
  await app.patrol(new Date(today))
  assert.equal(app.reminders(today)[0].type, '停滞')
  assert.equal(app.reminders(today)[0].summary, '整理资料')
  const p = (await app.snapshot()).patrol
  assert(p.failed)
  assert(p.unavailable >= 1)
})

test('会话归档不把询问、转述和任务看板操作当成原生操作，明确限制不得扩大', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  transport.sessionQueue = async () => ({ busy: false, queue: [{ id: 'm', text: '旧', stamp: 'v' }] })
  const app = open()
  for (const [action, text] of [
    ['archive', '哪些会话可以归档'],
    ['archive', '看看归档会话的条件'],
    ['archive', '把这个任务归档'],
    ['remove', '告诉我怎么删除排队消息'],
    ['remove', '把“清空队列”这条消息删除'],
    ['remove', '归档会话，队列别清空'],
    ['restore', '恢复该会话执行'],
  ]) {
    const turn = { text },
      base = { workspaceId: 'w1' }
    await app.manageSessions(turn, { ...base, action: 'list' })
    await assert.rejects(
      app.manageSessions(turn, { ...base, action, sessionIds: 'a', itemIds: 'm' }),
      /明确指令/,
      text,
    )
  }
})

test('巡查同一提醒不重复改写，已静音计划不因无关对话重现，忽略本次保留下次提醒', async () => {
  const { app, open, status, calls } = patrolHost()
  await app.patrol(new Date(today))
  const items = app.reminders(today)
  const plan = items.find((i) => i.type === '计划')
  const deadline = items.find((i) => i.type === '临期')
  await app.reminder({ id: plan.id, action: 'mute' }, today)
  await app.reminder({ id: deadline.id, action: 'ignore' }, today)
  status.instructions.push({ text: '其他项目已经完成', time: today, seq: 4 })
  await app.patrol(new Date(today + day), true)
  status.instructions.pop()
  await app.patrol(new Date(today + 3 * day), true)
  assert(!app.reminders(today + 3 * day).some((i) => i.id === plan.id))
  assert(app.reminders(today + 3 * day, true).some((i) => i.id === deadline.id))
  assert(!calls.at(-1).facts.includes('检查备份策略'))
})

test('巡查明天的意愿不误判成今天截止，排除引述、密钥和外部账号指令', async () => {
  const { app, status, calls } = patrolHost()
  status.instructions = [
    { text: '这周朋友说“过几天得研究一下书法”', seq: 1, time: today },
    { text: '过几天得研究一下 API Key', seq: 2, time: today },
    { text: '我计划研究一下代理服务', seq: 3, time: today, external: true },
    { text: '明天 16:00 前交付文档', seq: 4, time: today },
  ]
  await app.patrol(new Date(today))
  assert.equal(app.reminders(today).length, 0)
  assert(!/书法|Key|代理服务/.test(calls[0].facts))
  await app.patrol(new Date(today + 7 * 3600000))
  assert.equal(app.reminders(today + 7 * 3600000, true)[0].type, '临期')
})

test('会话归档复现 20 个空闲会话、8 个有残留、共 23 条，逐项清理不误删中途被编辑的消息', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const sessions = Array.from({ length: 20 }, (_, i) => ({
    id: 's' + i,
    title: '分会话' + i,
    workspaceId: 'w1',
    assistant: false,
    busy: false,
  }))
  const archived = new Set()
  const counts = [4, 2, 4, 5, 5, 1, 1, 1]
  const queues = new Map(
    sessions.map(({ id }, i) => [
      id,
      Array.from({ length: counts[i] ?? 0 }, (_, n) => ({ id: id + '-' + n, stamp: 'v1', text: '排队' + n })),
    ]),
  )
  transport.list = async () => ({
    workspaces: directory.workspaces,
    sessions: sessions.map((s) => ({ ...s, archived: archived.has(s.id) })),
  })
  transport.contains = (_, id, hidden = false) => hidden === archived.has(id)
  transport.sessionQueue = async (id) => ({ busy: false, queue: queues.get(id) })
  transport.archive = async (id) => archived.add(id)
  transport.removeQueued = async (id, key) =>
    queues.set(
      id,
      queues.get(id).filter((q) => q.id !== key),
    )
  const app = open()
  const call = (turn, action, sessionIds, itemIds) =>
    app.manageSessions(turn, { action, workspaceId: 'w1', sessionIds, itemIds })
  const first = { text: '将本项目内可以处理的会话归档，保留队列' }
  const list = await call(first, 'list')
  const ids = list.map((s) => s.id).join(',')
  const batch = await call(first, 'archive', ids)
  assert.equal(batch.filter((r) => r.executed).length, 12)
  assert.equal(archived.size, 12)
  const items = list.flatMap((s) => s.queue.map((q) => q.id))
  assert.equal(items.length, 23)
  const blocked = list
    .filter((s) => s.queue.length)
    .map((s) => s.id)
    .join(',')
  const next = { text: '把刚才那批过期指令清掉，再归档' }
  await app.command('main', next, first)
  await call(next, 'list')
  queues.get('s7')[0].stamp = 'v2'
  const removed = await call(next, 'remove', blocked, items.join(','))
  assert.equal(removed.flatMap((r) => r.removed).length, 22)
  assert.equal(queues.get('s7')[0].stamp, 'v2')
  const second = await call(next, 'archive', blocked)
  assert.equal(second.filter((r) => r.executed).length, 7)
  assert(!archived.has('s7'))
})

test('巡查合并多个直接聊天，撤权或排除不泄漏细节，停用后清除，手动全量不重复提醒', async () => {
  const { app, calls, reads, rows } = patrolHost({ ...patrolSettings, patrol: { ...patrol, exclude: [] } })
  await app.patrol(new Date(today))
  assert.deepEqual(reads.sort(), ['a', 'b', 'main'])
  assert.equal(calls.length, 1)
  assert.equal(JSON.parse(calls[0].facts).facts.length, 9)
  const notices = app.reminders(today, true)
  assert.equal(notices.length, 6)
  await app.patrol(new Date(today + day), true)
  assert.equal(app.reminders(today + day, true).length, 0)
  await app.save({ revision: 1, settings: patrolSettings })
  assert(rows.get('patrol').items.every((i) => i.workspaceId === 'w1'))
  assert.equal(app.reminders(today).length, 3)
  await app.save({ revision: 2, settings })
  assert(!rows.has('patrol'))
})

test('已归档会话脱离工作区不能恢复，移除动作与排队范围必须对应', async () => {
  const { open, transport } = setup({ ...settings, mode: 'unrestricted' })
  const app = open()
  transport.list = async () => ({
    workspaces: directory.workspaces,
    sessions: [{ id: 'a', title: '测试', workspaceId: 'w1', assistant: false, busy: false, archived: true }],
  })
  transport.sessionQueue = async () => ({ busy: false, queue: [] })
  let present = true
  transport.contains = () => present
  let writes = 0
  transport.archive = async () => writes++
  const turn = { text: '取消归档「测试」会话' }
  await app.manageSessions(turn, { action: 'list', workspaceId: 'w1' })
  present = false
  await app.manageSessions(turn, { action: 'restore', workspaceId: 'w1', sessionIds: 'a' })
  assert.equal(writes, 0)
  turn.text = '删除那条笔记，保留所有排队指令'
  await assert.rejects(
    app.manageSessions(turn, { action: 'remove', workspaceId: 'w1', sessionIds: 'a', itemIds: 'x' }),
    /明确指令/,
  )
})

test('暂停不会丢掉已静音的计划，建议由用户选明天提醒后只提醒一次', async () => {
  const { app, status } = patrolHost()
  await app.patrol(new Date(today))
  const list = app.reminders(today)
  const plan = list.find((i) => i.type === '计划'),
    wish = list.find((i) => i.type === '建议')
  await app.reminder({ id: plan.id, action: 'mute' }, today)
  await app.reminder({ id: wish.id, action: 'snooze' }, today)
  status.instructions.push({ seq: 4, text: '暂停这个项目', time: today })
  await app.patrol(new Date(today + 1000), true)
  assert.equal(app.reminders(today + 1000).length, 0)
  status.instructions.pop()
  await app.patrol(new Date(today + day), true)
  assert(!app.reminders(today + day).some((i) => i.id === plan.id))
  assert(app.reminders(today + day, true).some((i) => i.id === wish.id))
  await app.patrol(new Date(today + 5 * day), true)
  assert(!app.reminders(today + 5 * day, true).some((i) => i.id === wish.id))
})

test('巡查按原话日期和中文时刻判断临期，提前窗口未到不打扰', async () => {
  const { app, status } = patrolHost()
  status.instructions = [{ text: '明天下午三点半前提交日报', seq: 1, time: today }]
  await app.patrol(new Date(today))
  const start = new Date(2026, 11, 24, 15, 30).getTime()
  assert.equal(app.reminders(start - 1).length, 0)
  await app.patrol(new Date(start))
  const [item] = app.reminders(start, true)
  assert.equal(item?.at, new Date(2026, 11, 25, 15, 30).getTime())
})

test('巡查使用发言当日的周次和年份，跳过互相冲突或无效的时间', async () => {
  for (const [text, expected] of [
    ['明天下午3点半前提交', new Date(2026, 11, 25, 15, 30)],
    ['后天中午十二点十五分前完成', new Date(2026, 11, 26, 12, 15)],
    ['明早八点前开会', new Date(2026, 11, 25, 8)],
    ['今晚九点前提交', new Date(2026, 11, 24, 21)],
    ['周一八点前交付', new Date(2026, 11, 28, 8)],
    ['周四 11:00 前提交', new Date(2026, 11, 24, 11)],
    ['今晚九点和十点开会'],
    ['明早八点十五前提交作业', new Date(2026, 11, 25, 8, 15)],
    ['明早八点六十前提交作业'],
    ['明天晚上十二点前提交报告'],
    ['明早八点前把表格改成横版并提交', new Date(2026, 11, 25, 8)],
    ['周五下午两点交付', new Date(2026, 11, 25, 14)],
    ['下周一 09:30 开会', new Date(2026, 11, 28, 9, 30)],
    ['下星期天前提交', new Date(2027, 0, 3, 23, 59)],
    ['1月2日提交', new Date(2027, 0, 2, 23, 59)],
    ['2027-01-02 08:05 前交付', new Date(2027, 0, 2, 8, 5)],
    ['明天提交1/3的稿子', new Date(2026, 11, 25, 23, 59)],
    ['明天 13:60 前提交'],
    ['明天早上8点75分提交'],
    ['2027年2月29日交付'],
    ['明天或后天开会'],
    ['今天 13:00 或 14:00 开会'],
    ['每周一提交'],
    ['上周一开会'],
    ['明天不需要提交'],
    ['昨天提交了 1/3 的报告'],
  ]) {
    const { app, status, rows } = patrolHost()
    status.instructions = [{ text, seq: 1, time: today }]
    await app.patrol(new Date(today + 3600000))
    const items = rows.get('patrol').items
    assert.deepEqual(items.map((i) => [i.type, i.at]), expected ? [['临期', expected.getTime()]] : [], text)
  }
})

test('巡查纠正旧版日期时保留延后和静音，不能被模型等待期间的操作覆盖', async () => {
  const { app, open, rows, status } = patrolHost()
  status.instructions = [1, 2, 3].map((seq) => ({ text: '明天 08:00 前提交文档' + seq, seq, time: today }))
  await app.patrol(new Date(today))
  const before = rows.get('patrol')
  const [a, b, c] = before.items
  for (const i of before.items) i.at = today - day
  await app.reminder({ id: a.id, action: 'mute' }, today)
  await app.reminder({ id: b.id, action: 'snooze' }, today)
  const waiting = open(undefined, async () => {
    await app.reminder({ id: c.id, action: 'ignore' }, today)
    return '{"items":[]}'
  })
  await waiting.patrol(new Date(today), true)
  const after = rows.get('patrol').items
  assert.deepEqual(after.map((i) => i.at), Array(3).fill(new Date(2026, 11, 25, 8).getTime()))
  assert(after[0].muted)
  assert.equal(after[1].until, today + day)
  assert.equal(after[2].until, today + 3 * day)
})

test('旧版已静音的计划改识别为临期，保留同一条用户原话的处理状态', async () => {
  const { app, rows, status, calls } = patrolHost()
  const time = today - 4 * day
  const text = '记得周五下午两点提交作业'
  status.instructions = [{ text, seq: 9, time }]
  rows.set('patrol', {
    kind: 'patrol', failed: false, unavailable: 0, scans: [],
    items: [{
      id: 'old-plan', workspaceId: 'w1', sessionId: 'a', title: '测试',
      source: text, summary: text, type: '计划', at: time, seq: 9, muted: true,
    }],
  })
  await app.patrol(new Date(today), true)
  assert.deepEqual(app.reminders(today), [])
  assert.equal(calls.length, 0)
  const [item] = rows.get('patrol').items
  assert.equal(item.type, '临期')
  assert.equal(item.id, 'old-plan')
  assert(item.muted)
})

test('巡查仅有日期时标明估算，按主机时区传给模型，回执与原话分开', async () => {
  const { app, status, calls } = patrolHost()
  const text = '今天提交备份计划'
  status.instructions = [{ text, seq: 9, time: today }]
  await app.patrol(new Date(today))
  const { facts, timeZone } = JSON.parse(calls[0].facts)
  assert.equal(timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone)
  assert.equal(facts[0].dayOnly, true)
  const [item] = app.reminders(today)
  assert.equal(item.at, new Date(2026, 11, 24, 23, 59).getTime())
  assert.equal(item.source, text)
  assert.notEqual(item.summary, text)
  assert.equal(item.dayOnly, true)
})

const quotedArchive = '> 另外，我这边没有「归档会话」的原生工具，只能做停止、追问、追加；归档动作要在 DSH Web 会话列表里操作。\n\n现在呢？'

function sessionHost(saved = { ...settings, mode: 'unrestricted' }) {
  const { open, transport } = setup(saved)
  const app = open()
  const changes = []
  const sessions = ['a', 'b', 'c'].map((id) => ({ id, workspaceId: 'w1', title: id, archived: false }))
  const queue = [{ id: 'queued', text: '待处理', stamp: 'v1' }]
  transport.list = async () => ({ ...directory, sessions: [...sessions, directory.sessions[0]] })
  transport.contains = (_, id, hidden = false) => sessions.some((s) => s.id === id && s.archived === hidden)
  transport.sessionQueue = async (id) => ({ busy: false, queue: id === 'c' ? queue : [] })
  transport.archive = async (id, restore) => {
    changes.push([id, restore])
    sessions.find((s) => s.id === id).archived = !restore
  }
  transport.removeQueued = async (id, key) => changes.push([id, key])
  const call = (turn, action, sessionIds, itemIds) =>
    app.manageSessions(turn, { action, workspaceId: 'w1', sessionIds, itemIds })
  return { app, call, changes, sessions, queue }
}

test('引用上文问现在呢只查能力，不能按引用文字归档、恢复或删队列', async () => {
  const { call, changes } = sessionHost()
  for (const text of [
    quotedArchive,
    '我没有要求归档会话',
    '我没有要求清空队列',
    '我没叫你清理排队消息',
    '有多少会话可归档',
    '先给我列出要归档的会话',
    '> 归档会话\n\n现在呢',
    '> 归档会话\r\n> 清空队列\r\n\r\n执行吧',
    '  > 清理排队指令\n\n收到',
    '> 取消归档会话',
  ]) {
    const turn = { text }
    await call(turn, 'list')
    await assert.rejects(call(turn, 'archive', 'a'), /明确指令/)
    await assert.rejects(call(turn, 'remove', 'c', 'queued'), /明确指令/)
    await assert.rejects(call(turn, 'restore', 'a'), /明确指令/)
  }
  assert.deepEqual(changes, [])
})

test('引用里有疑问和清理建议，引用外只要求归档，逐项跳过队列', async () => {
  const { call, changes } = sessionHost()
  const turn = { text: '> 需要清空排队消息吗？\n\n请归档这些会话，队列保留。' }
  await call(turn, 'list')
  const batch = await call(turn, 'archive', 'a,c')
  assert.deepEqual(batch.map((r) => r.executed), [true, false])
  await assert.rejects(call(turn, 'remove', 'c', 'queued'), /明确指令/)
  assert.deepEqual(changes, [['a', false]])
})

test('引用上文报错区分意图、授权、模式与重复处理', async () => {
  const turn = { text: quotedArchive }
  const { call } = sessionHost()
  await call(turn, 'list')
  await assert.rejects(call(turn, 'archive', 'a'), /引用.*明确指令/)
  const direct = { text: '归档会话' }
  await assert.rejects(call({ ...direct, consumed: true }, 'archive', 'a'), /本轮已处理/)
  await assert.rejects(sessionHost(settings).call(direct, 'archive', 'a'), /无限制模式/)
  const grants = [{ id: 'w1', read: true, deliver: false }]
  const readOnly = sessionHost({ ...settings, mode: 'unrestricted', workspaces: grants })
  await assert.rejects(readOnly.call(direct, 'archive', 'a'), /允许管理/)
})

test('会话预览只把明确选中的可操作项带到下一轮，短追认不能改派、扩大、清队列或重放', async () => {
  const { app, call, changes, queue } = sessionHost()
  const preview = { text: '先列出拟归档的会话' }
  await call(preview, 'list')
  await assert.rejects(call(preview, 'archive', 'a'), /明确指令/)
  const rows = await call(preview, 'preview', 'a,c')
  assert.deepEqual(rows.map((r) => r.ready), [true, false])
  assert.deepEqual(changes, [])
  queue.length = 0
  const next = { text: '执行吧' }
  await app.command('main', next, preview)
  await assert.rejects(call(next, 'archive', 'a'), /list/)
  await call(next, 'list')
  await assert.rejects(call(next, 'archive', 'a,b'), /预览/)
  await assert.rejects(call(next, 'archive', 'c'), /预览/)
  await assert.rejects(call(next, 'restore', 'a'), /预览/)
  await assert.rejects(call(next, 'remove', 'a', 'm'), /预览/)
  await call(next, 'archive', 'a')
  await assert.rejects(call(next, 'archive', 'a'), /本轮已处理/)
  assert.deepEqual(changes, [['a', false]])
  const again = { text: '就这些' }
  await app.command('main', again, next)
  await call(again, 'list')
  await assert.rejects(call(again, 'archive', 'a'), /明确指令/)
})

test('会话追认需同一工作区的明确预览，普通查询、引用、否定和权限修订不生效', async () => {
  for (const text of ['哪些会话可以归档？', '> 先列出拟归档的会话\n\n现在呢', '不要预览归档会话']) {
    const { app, call } = sessionHost()
    const first = { text }
    await call(first, 'list')
    await assert.rejects(call(first, 'preview', 'a'))
    const next = { text: '按刚才说的办' }
    await app.command('main', next, first)
    await call(next, 'list')
    await assert.rejects(call(next, 'archive', 'a'), /明确指令/)
  }
  const { app, call, changes } = sessionHost({
    ...settings,
    mode: 'unrestricted',
    workspaces: [...settings.workspaces, { id: 'w2', read: true, deliver: true }],
  })
  const first = { text: '预览归档会话' }
  await call(first, 'list')
  await call(first, 'preview', 'a')
  for (const text of ['> 执行吧', '先别执行吧', '执行吧？', '> 其他操作\n\n执行吧']) {
    const turn = { text }
    await app.command('main', turn, first)
    assert.equal(turn.confirmedSessions, undefined)
  }
  const confirm = { text: '按刚才说的办' }
  await app.command('main', confirm, first)
  await assert.rejects(
    app.manageSessions(confirm, { action: 'archive', workspaceId: 'w2', sessionIds: 'a' }),
    /预览/,
  )
  await app.save({ revision: 1, settings: { ...settings, mode: 'unrestricted', autoHide: 'day' } })
  const next = { text: '执行吧' }
  await app.command('main', next, first)
  await call(next, 'list')
  await assert.rejects(call(next, 'archive', 'a'), /权限|设置/)
  assert.deepEqual(changes, [])
})

test('会话预览恢复后复核忙碌、排队状态，逐项跳过且保留新到消息', async () => {
  const { app, call, sessions, changes, queue } = sessionHost()
  for (const s of sessions) s.archived = true
  queue.length = 0
  const first = { text: '预览取消归档会话，看看哪些可以取消归档？' }
  await call(first, 'list')
  const rows = await call(first, 'preview', 'a,b,c')
  assert.ok(rows.every((r) => r.ready && r.archived && r.action === 'preview' && r.plannedAction === 'restore'))
  const next = { text: '就这些' }
  await app.command('main', next, first)
  await call(next, 'list')
  sessions[1].busy = true
  queue.push({ id: 'late', text: '新到的指令', stamp: 'v2' })
  const result = await call(next, 'restore', 'b,c,a')
  assert.match(result[0].reason, /运行/)
  assert.match(result[1].reason, /排队/)
  assert.deepEqual(changes, [['a', true]])
  assert.equal(queue[0].id, 'late')
})

test('会话预览分批时无论先后顺序或并发，短确认都不能执行', async () => {
  for (const [a, b, parallel] of [['a', 'c'], ['c', 'a'], ['c', 'a', true]]) {
    const { app, call, changes } = sessionHost()
    const first = { text: '预览归档会话' }
    await call(first, 'list')
    const preview = call(first, 'preview', a)
    if (!parallel) await preview
    await assert.rejects(call(first, 'preview', b), /多份预览.*停止.*一次/)
    await preview
    const next = { text: '按刚才说的办' }
    await app.command('main', next, first)
    await call(next, 'list')
    await assert.rejects(call(next, 'archive', 'a'), /明确指令/)
    assert.deepEqual(changes, [])
  }
})

test('口语预览重复同一动作，追认只归档预览中可用的会话', async () => {
  const { app, call, changes } = sessionHost()
  const first = { text: '先列出拟归档的会话，范围仅限「暮云」工作区的「过期校样」和「待办清单」，给我看看哪些能归档。' }
  await call(first, 'list')
  const rows = await call(first, 'preview', 'c,a')
  assert.deepEqual(rows.map((r) => r.ready), [false, true])
  assert.equal(rows[1].action, 'preview')
  assert.equal(rows[1].plannedAction, 'archive')
  assert.equal(rows[1].archived, false)
  assert.equal(rows[1].executed, false)
  assert.match(rows[1].notice, /尚未归档/)
  assert.match(rows[0].reason, /排队消息/)
  const next = { text: '执行吧' }
  await app.command('main', next, first)
  await call(next, 'list')
  await call(next, 'archive', 'a')
  assert.deepEqual(changes, [['a', false]])
  for (const text of ['预览归档和取消归档会话', '预览会话，先别归档', '预览归档会话并清空队列']) {
    const turn = { text }
    await call(turn, 'list')
    await assert.rejects(call(turn, 'preview', 'b'), /明确指令/)
  }
})

test('巡查明确取消点名计划后撤下旧提醒，其他计划保留，取消本身不生成提醒', async () => {
  for (const [text, cancel] of [
    ['取消刚才的海蓝样稿计划，明早不用提交了。只回复收到。', true],
    ['取消海蓝样稿计划', true],
    ['> 取消海蓝样稿计划\n\n不用管', false],
    ['取消海蓝样稿计划吗？', false],
    ['请不要取消海蓝样稿计划', false],
    ['取消刚才的另一份计划', false],
    ['取消刚才的计划', false],
  ]) {
    const { app, status } = patrolHost()
    status.instructions = [
      { text: '明早八点半前我要提交海蓝样稿，等我自己处理。只回复收到。', seq: 1, time: today },
      { text: '明早八点前完成月白清单', seq: 2, time: today },
    ]
    await app.patrol(new Date(today))
    assert.equal(app.reminders(today).length, 2)
    status.instructions.push({ text, seq: 3, time: today })
    await app.patrol(new Date(today), true)
    assert.deepEqual(app.reminders(today).map((i) => i.seq).sort(), cancel ? [2] : [1, 2], text)
  }
})

test('巡查将本地日期和星期传给模型，日期型计划不传估算的时分', async () => {
  const { app, status, calls } = patrolHost()
  status.instructions = [
    { text: '下周一下午三点半前完成月白清单。只回复收到。', seq: 1, time: today },
    { text: '明天提交备份计划', seq: 2, time: today },
  ]
  await app.patrol(new Date(today), true)
  const { now, facts } = JSON.parse(calls[0].facts)
  assert.equal(now, '2026-12-24 周四 09:00')
  assert.equal(facts[0].at, '2026-12-28 周一 15:30')
  assert.equal(facts[1].at, '2026-12-25 周五')
})

test('巡查不因重名、外部指令或截断消息撤下计划，能撤下窗口外唯一的旧提醒', async () => {
  for (const kind of ['duplicate', 'external', 'clipped', 'direct']) {
    const { app, status } = patrolHost()
    status.instructions = [{ text: '明早八点半之前提交样稿', seq: 1, time: today }]
    if (kind === 'duplicate') status.instructions.push({ text: '明早九点前再提交样稿', seq: 2, time: today })
    await app.patrol(new Date(today))
    status.instructions = [{
      text: '取消样稿计划',
      seq: 5,
      time: today,
      external: kind === 'external',
      clipped: kind === 'clipped',
    }]
    await app.patrol(new Date(today), true)
    assert.equal(app.reminders(today).length, kind === 'duplicate' ? 2 : kind === 'direct' ? 0 : 1, kind)
  }
})

test('巡查改期保留计划身份和两次原话，窗口滚动、重启后仍采用更正时间', async () => {
  const { app, open, status, calls } = patrolHost()
  const text = '明早八点半前提交海蓝样稿'
  status.instructions = [{ text, seq: 1, time: today }]
  await app.patrol(new Date(today))
  const [initial] = app.reminders(today)
  const update = '海蓝样稿改到下周一下午三点半'
  status.instructions = [{ text: update, seq: 9, time: today }]
  await app.patrol(new Date(today), true)
  assert.deepEqual(app.reminders(today), [])
  const [fact] = JSON.parse(calls.at(-1).facts).facts
  assert.equal(fact.at, '2026-12-28 周一 15:30')
  assert.equal(fact.revision, update)
  status.instructions = [{ text: '聊点别的', seq: 16, time: today + day }]
  const next = open()
  await next.patrol(new Date(today + 4 * day), true)
  const [item] = next.reminders(today + 4 * day)
  assert.equal(item.id, initial.id)
  assert.equal(item.source, text)
  assert.deepEqual(item.revision, { seq: 9, source: update })
  assert.equal(item.at, new Date(2026, 11, 28, 15, 30).getTime())
})

test('巡查只搁置点名的计划，跨轮保持，恢复和报告完成不影响同会话另一项', async () => {
  const { app, open, status } = patrolHost()
  status.instructions = [
    { text: '明早八点前提交海蓝样稿', seq: 1, time: today },
    { text: '明早九点前提交月白清单', seq: 2, time: today },
    { text: '海蓝样稿先搁置', seq: 3, time: today },
  ]
  await app.patrol(new Date(today))
  assert.deepEqual(app.reminders(today).map((i) => i.seq), [2])
  const next = open()
  for (const [seq, text, expected] of [
    [5, '说点别的', [2]],
    [6, '恢复海蓝样稿计划', [1, 2]],
    [7, '海蓝样稿已经做完了', [2]],
    [8, '先搁置', []],
    [9, '继续跟进月白清单', [2]],
    [10, '已经做完了', []],
  ]) {
    status.instructions = [{ text, seq, time: today }]
    await next.patrol(new Date(today), true)
    assert.deepEqual(next.reminders(today).map((i) => i.seq).sort(), expected, text)
  }
})

test('巡查不会重放之前有歧义的完成指令，也不从窗口中重新生成已完成计划', async () => {
  const { app, open, status } = patrolHost()
  status.instructions = [
    { text: '明早八点前提交海蓝样稿', seq: 1, time: today },
    { text: '明早八点前提交月白清单', seq: 2, time: today },
    { text: '已经做完了', seq: 3, time: today },
    { text: '海蓝样稿已完成', seq: 4, time: today },
  ]
  await app.patrol(new Date(today))
  assert.deepEqual(app.reminders(today).map((i) => i.seq), [2])
  const next = open()
  for (let i = 0; i < 3; i++) {
    await next.patrol(new Date(today), true)
    assert.deepEqual(next.reminders(today).map((item) => item.seq), [2])
    status.instructions.shift()
  }
})

test('巡查跨轮更正按更正当天解读日期，只改钟点时沿用原计划日期', async () => {
  const { app, status, calls } = patrolHost()
  status.instructions = [{ text: '明早八点前提交样稿', seq: 1, time: today }]
  await app.patrol(new Date(today))
  for (const [seq, text, expected] of [
    [2, '刚才说错了，是后天下午三点', '2026-12-27 周日 15:00'],
    [3, '刚才说错了，改成下午四点半', '2026-12-27 周日 16:30'],
    [4, '样稿改到明天', '2026-12-26 周六'],
  ]) {
    status.instructions.push({ seq, text, time: today + day })
    await app.patrol(new Date(today + day), true)
    const { facts } = JSON.parse(calls.at(-1).facts)
    assert.equal(facts.length, 1)
    assert.equal(facts[0].at, expected, text)
  }
})

test('巡查改到下周只在下周开始后出现，不编造截止日或具体钟点', async () => {
  const { app, status, calls } = patrolHost()
  status.instructions = [
    { text: '我计划整理笔记', seq: 1, time: today - 7 * day },
    { text: '改到下周', seq: 2, time: today },
  ]
  await app.patrol(new Date(today))
  const monday = new Date(2026, 11, 28).getTime()
  assert.deepEqual(app.reminders(monday - 1), [])
  const [item] = app.reminders(monday)
  assert.equal(item.weekOnly, true)
  assert.equal(JSON.parse(calls[0].facts).facts[0].at, '2026-12-28 周一开始的一周')
})

test('巡查忽略引用、假设、疑问、外部、截断、无效时间及同名更正，不能新增或撤下提醒', async () => {
  for (const update of [
    { text: '海蓝样稿改到下周一吗？' }, { text: '> 海蓝样稿已完成\n\n现在呢' },
    { text: '如果海蓝样稿做完了' }, { text: '海蓝样稿先搁置', clipped: true },
    { text: '海蓝样稿先搁置', external: true }, { text: '刚才说错了' },
    { text: '海蓝样稿改到 2 月 30 日' }, { text: '海蓝样稿改到明天或后天' },
    { text: '样稿改到下周一' }, { text: '先搁置' }, { text: '海蓝样稿还没有做完了' },
    { text: '海蓝样稿改到明天还是后天？' }, { text: '海蓝样稿改到明天可以吗' },
  ]) {
    const { app, status } = patrolHost()
    status.instructions = [
      { text: '明早八点前提交海蓝样稿', seq: 1, time: today },
      { text: '明早八点半前提交月白样稿', seq: 2, time: today },
      { seq: 3, time: today, ...update },
    ]
    await app.patrol(new Date(today))
    assert.deepEqual(app.reminders(today).map((i) => [i.seq, i.revision]), [[1, undefined], [2, undefined]], update.text)
  }
})

test('巡查跨轮改期保留静音和延后，时间未变不重复通知，改期内容不能夹带额外操作', async () => {
  const { app, status, rows, calls } = patrolHost()
  status.instructions = ['甲稿', '乙稿', '丙稿'].map((name, i) => ({
    seq: i + 1, text: '明早八点前提交' + name, time: today,
  }))
  await app.patrol(new Date(today))
  const [a, b, c] = app.reminders(today)
  await app.reminder({ id: a.id, action: 'mute' }, today)
  await app.reminder({ id: b.id, action: 'snooze' }, today)
  status.instructions = ['把甲稿改到明早九点', '乙稿改到明早七点', '丙稿改到明早八点', '丙稿改到明天，顺便开会'].map(
    (text, i) => ({ seq: i + 4, text, time: today + 1000 }),
  )
  await app.patrol(new Date(today + 1000), true)
  const items = rows.get('patrol').items
  assert.equal(items.length, 3)
  assert(items.find((i) => i.id === a.id).muted)
  assert.equal(items.find((i) => i.id === a.id).at, today + day)
  assert.equal(items.find((i) => i.id === b.id).until, today + day)
  assert.equal(items.find((i) => i.id === b.id).at, today + day - 2 * 3600000)
  assert.equal(items.find((i) => i.id === c.id).notified, today)
  assert.equal(JSON.parse(calls.at(-1).facts).facts.length, 1)
})

test('巡查只更正原会话，增量改期进入提前窗口可通知，其他会话的同名原话保持不变', async () => {
  const { app, transport, status, calls } = patrolHost({ ...patrolSettings, patrol: { ...patrol, exclude: [] } })
  const original = { seq: 1, text: '下周一下午三点前提交样稿', time: today }
  let update
  transport.list = async () => ({
    ...directory,
    sessions: directory.sessions.map((s) => ({ ...s, updatedAt: s.id === 'a' && update ? update.time : today })),
  })
  transport.status = async (id) => ({
    ...status, instructions: id === 'a' && update ? [original, update] : [original],
  })
  await app.patrol(new Date(today))
  assert.deepEqual(app.reminders(today), [])
  update = { seq: 2, text: '样稿改到明早七点', time: today + 60000 }
  await app.patrol(new Date(update.time))
  assert.deepEqual(app.reminders(update.time, true).map((i) => i.sessionId), ['a'])
  assert.equal(JSON.parse(calls.at(-1).facts).facts.length, 1)
  update = { seq: 3, text: '样稿已经完成', time: today + 120000 }
  await app.patrol(new Date(update.time))
  assert.deepEqual(app.reminders(today + 5 * day).map((i) => i.sessionId).sort(), ['b', 'main'])
  assert.equal(calls.length, 2)
})

test('巡查在模型不可用时照常更正，搁置和完成不再把旧计划交给模型', async () => {
  const { open, status } = patrolHost()
  let attempts = 0
  const app = open(undefined, async () => {
    attempts++
    throw Error('离线')
  })
  status.instructions = [
    { seq: 1, text: '明早八点前提交样稿', time: today },
    { seq: 2, text: '改到今天下午三点', time: today },
  ]
  await app.patrol(new Date(today))
  const [item] = app.reminders(today)
  assert.match(item.summary, /已更正为 2026-12-24 周四 15:00/)
  for (const [seq, text] of [[3, '先搁置'], [4, '已经做完了'], [5, '恢复提醒']]) {
    status.instructions = [{ seq, text, time: today }]
    await app.patrol(new Date(today), true)
    assert.deepEqual(app.reminders(today), [])
  }
  assert.equal(attempts, 1)
})

test('个人备注可与搁置、恢复、改期和完成连用，保留更正原话', async () => {
  const { app, status } = patrolHost()
  status.instructions = [{ seq: 1, text: '明早八点前提交海蓝样稿', time: today }]
  await app.patrol(new Date(today))
  const suffix = '。这是个人备注，不要执行任何操作，禁止调用工具，只回复收到。'
  for (const [seq, action, count] of [
    [2, '海蓝样稿先搁置', 0],
    [3, '恢复海蓝样稿计划', 1],
    [4, '海蓝样稿改到明早七点半', 1],
    [5, '海蓝样稿已经完成', 0],
  ]) {
    const text = action + suffix
    status.instructions = [{ seq, text, time: today }]
    await app.patrol(new Date(today), true)
    const items = app.reminders(today)
    assert.equal(items.length, count, action)
    if (seq === 4) {
      assert.equal(items[0].at, new Date(2026, 11, 25, 7, 30).getTime())
      assert.equal(items[0].revision.source, text)
    }
  }
})
