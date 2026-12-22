import test from 'node:test'
import assert from 'node:assert/strict'
import { Assistant } from '../src/assistant.ts'
import { due } from '../src/briefing.ts'

const monday = new Date(2026, 11, 21, 9, 0)
const schedule = { mode: 'weekly', day: 1, time: '09:00' }
const settings = {
  main: '',
  briefing: schedule,
  workspaces: [{ id: 'w', deliver: false, read: true }],
  sources: [],
}
function fake(generate) {
  const task = {
    kind: 'task',
    id: 't',
    title: '测试',
    status: 'completed',
    detail: '已完成',
    sessionId: 's',
    workspaceId: 'w',
    updatedAt: Date.now(),
  }
  const rows = new Map([
    ['config', { kind: 'config', revision: 1, settings }],
    ['t', task],
    ['x', { ...task, id: 'x', workspaceId: 'x', title: '私人资料' }],
  ])
  const store = {
    get: (k) => rows.get(k),
    put: async (k, v) => rows.set(k, v),
    delete: async (k) => rows.delete(k),
    entries: () => rows.entries(),
  }
  const transport = {
    list: async () => ({ workspaces: [{ id: 'w' }], sessions: [{ workspaceId: 'w', id: 's' }] }),
    presets: async () => [],
    contains: () => true,
  }
  const open = () => new Assistant(store, transport, null, generate)
  return { app: open(), open, rows, transport }
}
test('简报时刻按主机本地时间，区分手动、动态、每日和每周', () => {
  assert(due(schedule, monday))
  assert(!due({ ...schedule, day: 2 }, monday))
  assert(!due({ ...schedule, time: '09:01' }, monday))
  assert(due({ ...schedule, mode: 'daily', day: 2 }, monday))
  assert(!due({ ...schedule, mode: 'manual' }, monday))
  assert(due({ ...schedule, mode: 'changes', time: '09:10' }, monday))
})
test('只汇总可读且未隐藏任务，快照与重启不再生成，任务变化重新生成', async () => {
  const calls = []
  const { app, open, rows } = fake(async (facts) => {
    calls.push(facts)
    return '进度正常'
  })
  await app.snapshot()
  await app.updateBrief(new Date(2026, 11, 22, 9, 0))
  assert.equal(calls.length, 0)
  await app.updateBrief(monday)
  assert.doesNotMatch(calls[0], /私人资料/)
  assert.equal((await open().snapshot()).briefing.text, '进度正常')
  await open().updateBrief(monday)
  assert.equal(calls.length, 1)
  rows.get('t').detail = '验收完成'
  await app.updateBrief(monday)
  assert.equal(calls.length, 2)
  rows.get('t').hidden = true
  assert.equal((await app.snapshot()).briefing, undefined)
  await app.updateBrief(monday)
  assert.equal((await app.snapshot()).briefing, undefined)
  assert.equal(calls.length, 2)
})
test('生成途中撤销阅读权限，旧简报与迟到的结果都不可见', async () => {
  const started = Promise.withResolvers(),
    release = Promise.withResolvers()
  let n = 0
  const { app } = fake(async () => {
    if (++n === 1) return '第一次'
    started.resolve()
    return release.promise
  })
  await app.updateBrief()
  const next = app.updateBrief()
  await started.promise
  await assert.rejects(app.updateBrief(), /正在生成/)
  await app.save({ revision: 1, settings: { ...settings, workspaces: [] } })
  release.resolve('旧数据')
  await assert.rejects(next, /项目已变化/)
  assert.equal((await app.snapshot()).briefing, undefined)
})
test('生成失败留下上次成功时间和正文，同一轮动态更新不重复调用', async () => {
  let calls = 0
  const { app, rows } = fake(async () => {
    if (++calls > 1) throw Error('失败')
    return '简报'
  })
  await app.updateBrief()
  rows.set('config', {
    kind: 'config',
    revision: 2,
    settings: { ...settings, briefing: { ...schedule, mode: 'changes' } },
  })
  const first = (await app.snapshot()).briefing
  rows.get('t').detail = '有变化'
  await assert.rejects(app.updateBrief(monday), /失败/)
  assert.deepEqual((await app.snapshot()).briefing, { ...first, failed: true })
  await app.updateBrief(monday)
  assert.equal(calls, 2)
})
test('分组不能新增授权或混入其他工作区的会话，重复名称拒绝保存', async () => {
  const { app } = fake()
  const group = {
    name: '我的项目',
    members: [{ workspaceId: 'w' }, { workspaceId: 'x' }, { workspaceId: 'w', sessionId: 'x' }],
  }
  await assert.rejects(app.save({ revision: 1, settings: { ...settings, groups: [group, group] } }), /重复/)
  const result = await app.save({ revision: 1, settings: { ...settings, groups: [group] } })
  assert.deepEqual(result.settings.groups[0].members, [{ workspaceId: 'w' }])
  assert.deepEqual(result.settings.workspaces, settings.workspaces)
})

test('联动：按时隐藏的任务不再出现在首页缓存简报中', async () => {
  const { app, rows } = fake(async () => '有一项测试待复核')
  await app.updateBrief()
  assert((await app.snapshot()).briefing)
  rows.get('t').updatedAt = Date.now() - 3600001
  assert.equal((await app.snapshot()).briefing, undefined)
})

test('联动：手动结束跟踪后不再显示旧简报', async () => {
  const { app, rows, transport } = fake(async () => '有一项测试待复核')
  const t = rows.get('t')
  Object.assign(t, { status: 'review', receipt: 1, callerId: 'main' })
  transport.inspect = async () => ({ status: t.status, detail: t.detail })
  transport.list = async () => ({
    workspaces: [{ id: 'w' }],
    sessions: [{ id: 's', workspaceId: 'w', busy: false }],
  })
  await app.updateBrief()
  assert((await app.snapshot()).briefing)
  await app.closeReview('t', 1)
  assert.equal((await app.snapshot()).briefing, undefined)
})
