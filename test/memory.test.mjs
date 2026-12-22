import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Memory } from '../src/memory.ts'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'gw-memory-'))
  const index = join(root, 'index.sqlite')
  const source = { id: 'notes', path: join(root, '笔记'), writable: true }
  mkdirSync(source.path)
  const sources = [source]
  let current = new Memory(index)
  t.after(() => {
    current.close()
    rmSync(root, { recursive: true })
  })
  return {
    root, source, sources,
    get memory() { return current },
    restart() {
      current.close()
      current = new Memory(index)
      return current
    },
  }
}

test('从获准的 Markdown 子目录按中文关键词找到笔记，重启后可按原 ID 读取并标注出处', t => {
  const { source, sources, memory, restart } = fixture(t)
  mkdirSync(join(source.path, '计划'))
  writeFileSync(join(source.path, '计划', '说明.md'), '# 项目甲\n\n界面语言选中文。\n')
  const [hit] = memory.search(sources, '中文')
  assert.equal(hit.title, '项目甲')
  assert.equal(hit.path, '计划/说明.md')
  assert.equal(hit.source, 'notes')
  assert.equal(restart().read(sources, hit.id).text, '界面语言选中文。')
})

test('记住新偏好后换会话，更正与删除跨重启生效，旧值不复活', t => {
  const { sources, memory, restart } = fixture(t)
  const note = memory.write(sources, 'notes', '项目甲', '界面语言选中文')
  assert.equal(restart().read(sources, note.id).text, '界面语言选中文')
  const session = restart()
  assert.equal(session.write(sources, 'notes', '项目甲', '界面语言改为英文', note.id).id, note.id)
  const next = restart()
  assert.deepEqual(next.search(sources, '中文'), [])
  assert.equal(next.search(sources, '英文')[0].id, note.id)
  next.forget(sources, note.id)
  const last = restart()
  assert.deepEqual(last.search(sources, '项目甲'), [])
  assert.throws(() => last.read(sources, note.id))
})

test('普通 Markdown 始终只读；撤回写权限后连助理创建的记录也不可修改', t => {
  const { source, sources, memory } = fixture(t)
  const path = join(source.path, 'USER.md')
  writeFileSync(path, '默认用中文')
  const [profile] = memory.search(sources, '默认')
  const managed = memory.write(sources, 'notes', '问候', '你好')
  assert.throws(() => memory.write(sources, 'notes', '问候', '新内容', profile.id), /只读/)
  assert.throws(() => memory.forget(sources, profile.id), /只读/)
  assert.equal(readFileSync(path, 'utf8'), '默认用中文')
  source.writable = false
  assert.throws(() => memory.write(sources, 'notes', '问候', '新内容', managed.id), /只读/)
  assert.throws(() => memory.forget(sources, managed.id), /只读/)
  assert.equal(memory.read(sources, managed.id).text, '你好')
})

test('撤回资料集、切换同名来源或外部编辑与删除后，不能检索旧内容', t => {
  const { source, sources, root, memory } = fixture(t)
  const path = join(source.path, 'MEMORY.md')
  writeFileSync(path, '只分享给助理的记录')
  const [hit] = memory.search(sources, '分享')
  assert.throws(() => memory.read([], hit.id), /无权/)
  assert.deepEqual(memory.search([], '助理'), [])
  mkdirSync(join(root, '乙'))
  const replacement = [{ ...source, path: join(root, '乙') }]
  assert.deepEqual(memory.search(replacement, ''), [])
  writeFileSync(path, '无需保留的旧值')
  assert.deepEqual(memory.search(sources, '助理'), [])
  assert.equal(memory.search(sources, '旧值')[0].id, hit.id)
  rmSync(path)
  assert.deepEqual(memory.search(sources, '旧值'), [])
})

test('初次与再次访问都拒绝越界路径和符号链接，不向替换过的目录写入', t => {
  const { source, sources, root, memory } = fixture(t)
  const hidden = join(root, '未授权')
  const nested = join(source.path, 'project')
  mkdirSync(hidden)
  mkdirSync(nested)
  writeFileSync(join(hidden, 'result.md'), '私聊')
  writeFileSync(join(nested, 'result.md'), '公开')
  symlinkSync(hidden, join(source.path, 'other'), 'dir')
  const [hit] = memory.search(sources, '')
  assert.throws(() => memory.read(sources, '../未授权/result.md'))
  rmSync(nested, { recursive: true })
  symlinkSync(hidden, nested, 'dir')
  assert.throws(() => memory.read(sources, hit.id))
  assert.deepEqual(memory.search(sources, ''), [])
  symlinkSync(hidden, join(source.path, 'gw-assistant'), 'dir')
  assert.throws(() => memory.write(sources, 'notes', '标题', '机密'))
  assert.throws(() => memory.search([{ ...source, path: nested }], '私聊'))
  assert.throws(() => memory.search([{ ...source, path: 'relative' }], ''), /绝对路径/)
})

test('自动召回支持中文问句、大小写混合和可定位摘要，空查询优先用户核心资料', t => {
  const { source, sources, memory } = fixture(t)
  writeFileSync(join(source.path, 'ABC.md'), '无关记录')
  writeFileSync(join(source.path, 'USER.md'), '用户偏好')
  writeFileSync(join(source.path, '设计.md'), '# 项目甲\n' + '背景。'.repeat(300) + '界面语言设置为中文，使用 React。')
  assert.equal(memory.search(sources, '', 1)[0].path, 'USER.md')
  const [result] = memory.search(sources, '项目甲的界面语言是什么？')
  assert.equal(result.title, '项目甲')
  assert.match(result.text, /界面语言设置为中文/)
  assert(result.text.length < 500)
  assert.equal(memory.search(sources, 'react')[0].id, result.id)
  assert.equal(memory.search(sources, '语言')[0].id, result.id)
  assert.deepEqual(memory.search(sources, '不存在的计划'), [])
})

test('标题或正文为空、标题跨行时拒绝写入，原记忆保持可读', t => {
  const { memory, sources } = fixture(t)
  const saved = memory.write(sources, 'notes', '界面语言', '中文')
  for (const [title, text] of [['', '英语'], ['变更\n标题', '英语'], ['语言', '  ']]) {
    assert.throws(() => memory.write(sources, 'notes', title, text, saved.id), /标题|正文/)
  }
  assert.equal(memory.read(sources, saved.id).text, '中文')
})

test('中文提问直接紧跟英文项目名也能召回', t => {
  const { memory, sources } = fixture(t)
  memory.write(sources, 'notes', 'GW', '默认连接使用本机地址')
  assert.equal(memory.search(sources, 'GW之前怎么约定的？')[0]?.title, 'GW')
})

test('可写目录内带类似名称的普通文件也不会被识别成助理记录', t => {
  const { source, sources, memory } = fixture(t)
  mkdirSync(join(source.path, 'gw-assistant'))
  writeFileSync(join(source.path, 'gw-assistant', 'a'.repeat(36) + '.md'), '手工记录')
  const [result] = memory.search(sources, '手工记录')
  assert.throws(() => memory.forget(sources, result.id), /只读/)
})
