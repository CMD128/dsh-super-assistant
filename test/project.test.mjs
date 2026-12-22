import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Assistant } from '../src/assistant.ts'

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'projects-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const rows = new Map()
  const state = { sessions: [], workspaces: [{ id: 'old', name: '原有' }] }
  const sent = []
  const transport = {
    list: async () => structuredClone(state),
    presets: async () => [{ id: 'code' }, { id: 'chat' }],
    register: async (path, name) => {
      const id = 'w-' + name
      state.workspaces.push({ id, name, path })
      return id
    },
    createSession: async (workspaceId, preset, title) => {
      const id = 's-' + workspaceId
      state.sessions.push({ id, workspaceId, title, preset, assistant: false, busy: false })
      return id
    },
    contains: (w, s) => state.sessions.some((row) => row.id === s && row.workspaceId === w),
    send: async (request) => {
      const ref = { sessionId: request.sessionId, messageId: 'msg' }
      await request.beforeSend(ref)
      request.onDispatch()
      sent.push(request)
      return ref
    },
    inspect: async () => ({ status: 'delivered', detail: '已送达' }),
  }
  const app = new Assistant(
    {
      get: (k) => rows.get(k),
      entries: () => rows.entries(),
      put: async (k, v) => {
        rows.set(k, v)
      },
      delete: async (k) => rows.delete(k),
    },
    transport,
  )
  const settings = {
    main: '',
    mode: 'assistant',
    projects: { root, preset: 'code', read: true },
    workspaces: [{ id: 'old', deliver: false, read: true }],
    sources: [],
  }
  const save = (patch = {}, revision = 0) => app.save({ revision, settings: { ...settings, ...patch } })
  return { app, state, root, sent, transport, save, settings }
}

const input = { kind: 'project', projectName: '个人财务管理', body: '负责需求分析' }
const prompt = '开个新项目叫个人财务管理，建好工作区，安排一个会话负责需求分析'

test('A4 明确新建项目时登记工作区、创建指定会话并只投递一次', async (t) => {
  const { app, save, sent, root, state } = setup(t)
  await save()
  const turn = { text: prompt }
  const result = await app.propose('main', input, turn)
  assert.equal(result.executed, true)
  assert.equal(result.sessionId, 's-w-个人财务管理')
  assert.ok(existsSync(join(root, input.projectName)))
  assert.equal(state.sessions[0].preset, 'code')
  assert.equal(state.sessions[0].title, '负责需求分析')
  assert.equal(sent.length, 1)
  assert.match(sent[0].message, /^负责需求分析\n/)
  const s = await app.snapshot()
  assert.equal(s.tasks[0].sessionId, result.sessionId)
  assert.equal(s.revision, 2)
  assert.deepEqual(s.settings.workspaces, [
    { id: 'old', deliver: false, read: true },
    { id: result.workspaceId, deliver: true, read: true },
  ])
  await assert.rejects(app.propose('main', input, turn), /已执行/)
})

test('新会话标题只取简介首行，限制长度，敏感正文不带进标题', async (t) => {
  const { app, save, state } = setup(t)
  await save({ mode: 'confirm' })
  for (const [projectName, brief, body, title] of [
    ['晨星', '调研示例网站\n附加说明', '核查资料', '调研示例网站'],
    ['海风', '', '核查凭据配置', '海风'],
    ['朝阳', '🌊'.repeat(40), '核查资料', '🌊'.repeat(36)],
  ]) {
    const { id } = await app.propose('main', { kind: 'project', projectName, brief, body })
    await app.submit(id)
    assert.equal(state.sessions.at(-1).title, title)
  }
})

test('无限制模式可直接新建带部署任务的项目，关闭新建开关仍不创建', async (t) => {
  const { app, save, state, sent, root, settings } = setup(t)
  const body = '整理部署文档'
  const request = { kind: 'project', projectName: '晴天', body }
  const text = '新建项目晴天，整理部署文档'
  await save({ mode: 'unrestricted', projects: undefined })
  await assert.rejects(app.propose('main', request, { text }), /启用新建项目/)
  assert(!existsSync(join(root, '晴天')))
  await save({ mode: 'unrestricted', projects: settings.projects }, 1)
  assert.equal((await app.propose('main', request, { text })).state, 'tracking')
  assert.equal(state.sessions.length, 1)
  assert.deepEqual(sent.map((s) => s.message.split('\n')[0]), [body])
})

test('A4 关闭时、越界名、同名工作区和已有目录均不接管', async (t) => {
  const { app, save, state, root } = setup(t)
  const launch = (projectName) =>
    app.propose('main', { kind: 'project', projectName }, { text: '创建项目' + projectName })
  await assert.rejects(launch('未启用'), /启用/)
  await save()
  for (const name of ['../越界', '/tmp/越界', '.git', '子目录/项目', 'a\\b', '项目\u202e名'])
    await assert.rejects(launch(name), /单层/)
  await assert.rejects(launch('原有'), /同名/)
  assert(!existsSync(join(root, '原有')))
  mkdirSync(join(root, '已有'))
  symlinkSync(root, join(root, '链接'))
  for (const name of ['已有', '链接']) await assert.rejects(launch(name), /已存在/)
  assert.equal(state.workspaces.length, 1)
  assert.equal(state.sessions.length, 0)
})

test('A4 请求有歧义、含敏感信息、改写或选择其他预设均先确认', async (t) => {
  const { app, save, state, root, sent } = setup(t)
  await save()
  for (const text of [
    '如果' + prompt,
    prompt + '？',
    prompt + '，先别执行',
    prompt + '并部署',
    '创建项目个人财务管理二期，负责需求分析',
    '新建项目个人财务管理，先调研',
  ]) {
    const result = await app.propose('main', input, { text })
    assert(!result.executed, text)
  }
  const alt = await app.propose('main', { ...input, preset: 'chat' }, { text: prompt })
  assert(!alt.executed)
  assert(!existsSync(join(root, input.projectName)))
  await app.submit(alt.id)
  assert.equal(state.sessions[0].preset, 'chat')
  assert.equal(sent.length, 1)
  assert.equal((await app.snapshot()).drafts.length, 6)
})

test('A4 确认模式下创建空会话，修改设置后旧草稿失效，重复提交只成功一次', async (t) => {
  const { app, save, state, sent } = setup(t)
  await save({ mode: 'confirm' })
  const first = await app.propose('main', input, { text: prompt })
  await save({ mode: 'confirm', autoHide: 'day' }, 1)
  await assert.rejects(app.submit(first.id), /失效/)
  const { id } = await app.propose('main', { kind: 'project', projectName: '空白' })
  const results = await Promise.allSettled([app.submit(id), app.submit(id)])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  assert.equal(state.sessions.length, 1)
  assert.equal(state.sessions[0].title, '空白')
  assert.equal(sent.length, 0)
  assert.equal((await app.snapshot()).settings.workspaces.at(-1).read, true)
})

test('A4 首次发送失败后只保留给新会话的交办草稿，不重复创建', async (t) => {
  const { app, save, state, sent, transport } = setup(t)
  await save()
  const send = transport.send
  transport.send = async () => {
    throw Error('目标忙')
  }
  await assert.rejects(app.propose('main', input, { text: prompt }), /会话已创建.*目标忙/)
  const { drafts } = await app.snapshot()
  assert.equal(drafts[0].kind, 'task')
  transport.send = send
  await app.submit(drafts[0].id)
  assert.equal(state.sessions.length, 1)
  assert.equal(sent.length, 1)
})

test('A4 工作区登记后建会话失败，保留工作区且明确报告', async (t) => {
  const { app, save, transport, state, sent } = setup(t)
  await save()
  transport.createSession = async () => {
    throw Error('预设加载失败')
  }
  await assert.rejects(app.propose('main', input, { text: prompt }), /已登记并授权工作区.*预设加载失败/)
  assert.equal(state.workspaces.length, 2)
  assert.equal(sent.length, 0)
  assert.equal((await app.snapshot()).drafts.length, 0)
})

test('A4 重复创建被拒绝后工作台没有无效的确认按钮', async (t) => {
  const { app, save } = setup(t)
  await save()
  await app.propose('main', input, { text: prompt })
  await assert.rejects(app.propose('main', input, { text: prompt }), /同名/)
  assert.deepEqual((await app.snapshot()).drafts, [])
})

test('A4 默认项目目录变成其他位置的链接时禁止创建', async (t) => {
  const { app, root, save, settings } = setup(t)
  const dir = join(root, '目录')
  mkdirSync(dir)
  await save({ projects: { ...settings.projects, root: dir } })
  rmSync(dir, { recursive: true })
  symlinkSync(root, dir)
  await assert.rejects(app.propose('main', input, { text: prompt }), /父目录已变化/)
  assert(!existsSync(join(root, input.projectName)))
})

test('A4 宿主登记失败后没有新增工作区权限、不重试也不删除目录', async (t) => {
  const { app, save, settings, root, transport } = setup(t)
  await save()
  transport.register = async () => {
    throw Error('登记失败')
  }
  await assert.rejects(app.propose('main', input, { text: prompt }), /已创建目录.*登记失败/)
  assert(existsSync(join(root, input.projectName)))
  const s = await app.snapshot()
  assert.deepEqual(s.settings, settings)
  assert.equal(s.revision, 1)
  assert.equal(s.drafts.length + s.tasks.length, 0)
})

for (const [projectName, text, body, expected] of [
  [
    '晨星',
    '新建项目晨星，在项目根目录创建 README.md，内容只有“晨星验收42”，完成后给我文件路径。',
    null,
    '在项目根目录创建 README.md，内容只有“晨星验收42”，完成后给我文件路径。',
  ],
  [
    '纸鹤',
    '帮我整个新项目叫纸鹤，安排个人去做一个计算器的需求清单，先用两句话回复，不写代码。',
    '安排个人去做一个计算器的需求清单，先用两句话回复，不写代码。',
  ],
  [
    '白鹭',
    '开个新项目叫白鹭，首个任务是“列出两项界面验收标准，仅回复两句话”。',
    '列出两项界面验收标准，仅回复两句话',
  ],
])
  test('真实模型参数回放 ' + projectName, async (t) => {
    const { app, save, sent } = setup(t)
    await save()
    const result = await app.propose('main', { kind: 'project', projectName, body: body ?? text }, { text })
    assert.equal(result.executed, true)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].message.split('\n')[0], expected ?? body)
    if (body) assert.equal(sent[0].message, body)
  })

test('个人推荐仅在保存时创建专用目录，自定义路径和链接不会自动采用', async (t) => {
  const { app, save, root, transport } = setup(t)
  const previous = process.env.HOME
  process.env.HOME = root
  t.after(() => {
    process.env.HOME = previous
  })
  transport.presets = async () => [{ id: 'standard' }]
  const { personalDefaults, settings } = await app.snapshot()
  assert(!settings.projects)
  const projects = { root: join(root, 'DSH-Projects'), preset: 'standard', read: true }
  assert.deepEqual(personalDefaults.projects, projects)
  assert.equal(personalDefaults.memory.path, join(root, 'DSH-Memory'))
  assert.equal(personalDefaults.memory.writable, true)
  const sources = [personalDefaults.memory]
  assert(!existsSync(sources[0].path))
  await assert.rejects(save({ projects, sources: [{ ...sources[0], path: join(root, 'typo') }] }))
  assert(!existsSync(projects.root))
  assert(!existsSync(join(root, 'typo')))
  symlinkSync(root, sources[0].path)
  await assert.rejects(save({ projects, sources }), /专用目录/)
  rmSync(sources[0].path)
  await save({ projects, sources })
  assert(existsSync(sources[0].path))
  assert(existsSync(projects.root))
  assert.equal((await app.snapshot()).personalDefaults.memory, undefined)
})

test('口语新建可识别给我整个，讨论、否定、敏感和错名整句均不触发', async (t) => {
  const { app, save, sent, state } = setup(t)
  await save()
  const create = (text) => app.propose('main', { kind: 'project', projectName: '纸灯', body: text }, { text })
  for (const text of [
    '如果我想新建项目纸灯，你会怎么安排？先别创建，只说计划。',
    '帮我整个新项目叫纸灯，先别建。',
    '帮我整个新项目叫纸灯，部署到线上。',
    '新建项目纸灯二期，做份清单。',
  ]) {
    assert.equal((await create(text)).executed, false)
  }
  assert.equal(state.sessions.length, 0)
  const receipt = await create('给我整个新项目叫纸灯：写一份清单。')
  assert.equal(receipt.state, 'tracking')
  assert.equal(receipt.taskId, (await app.tasks())[0].id)
  assert.equal(sent[0].message.split('\n')[0], '写一份清单。')
})

test('C3 只补回原话中间明确遗漏的短答限制，保持其他改写待确认', async (t) => {
  const { app, save, sent } = setup(t)
  await save()
  const text = '帮我整个新项目叫纸鹤，安排个人去做一个计算器的需求清单，先用两句话回复，不写代码。'
  const launch = (body) => app.propose('main', { kind: 'project', projectName: '纸鹤', body }, { text })
  for (const body of ['去做一个计算器的需求清单', '做计算器，不写代码。']) {
    assert.equal((await launch(body)).state, 'pending_confirmation')
  }
  const result = await launch('去做一个计算器的需求清单，不写代码。')
  assert.equal(result.state, 'tracking')
  assert.deepEqual(
    sent.map((s) => s.message),
    ['去做一个计算器的需求清单，先用两句话回复，不写代码。'],
  )
})

test('新项目不能配置为已取消的只交办权限', async (t) => {
  const { save, settings } = setup(t)
  await assert.rejects(save({ projects: { ...settings.projects, read: false } }), /允许管理/)
})

test('本轮指定目录时在默认目录之外创建、登记和交办，下一次仍用默认目录', async (t) => {
  const { app, root, save, settings, state, sent } = setup(t)
  const fallback = join(root, '默认')
  const parentDir = join(root, 'NAS 项目')
  mkdirSync(fallback)
  mkdirSync(parentDir)
  await save({ projects: { ...settings.projects, root: fallback } })
  const text = `请在「${parentDir}」下新建项目晨星，整理需求`
  const created = await app.propose('main', {
    kind: 'project', projectName: '晨星', parentDir, body: text,
  }, { text })
  assert.equal(created.executed, true)
  assert.equal(state.workspaces.at(-1).path, join(parentDir, '晨星'))
  assert(existsSync(join(parentDir, '晨星')))
  assert(!existsSync(join(fallback, '晨星')))
  assert.match(sent[0].message, /^整理需求\n/)
  assert(!sent[0].message.includes(parentDir))
  const next = await app.propose('main', { kind: 'project', projectName: '白鹭' }, { text: '新建项目白鹭' })
  assert.equal(next.executed, true)
  assert.equal(state.workspaces.at(-1).path, join(fallback, '白鹭'))
  assert.equal((await app.snapshot()).settings.projects.root, fallback)
})

test('后置位置即使被工具漏传也能绑定到确认草稿，不把位置传给执行者', async (t) => {
  const { app, save, root, sent } = setup(t)
  const parentDir = join(root, '临时项目')
  mkdirSync(parentDir)
  await save({ mode: 'confirm' })
  const text = `新建项目青鸟，放到 ${parentDir}，整理清单`
  const pending = await app.propose('main', { kind: 'project', projectName: '青鸟', body: text }, { text })
  assert.equal(pending.executed, false)
  assert.equal((await app.snapshot()).drafts[0].parentDir, parentDir)
  assert(!existsSync(join(parentDir, '青鸟')))
  await app.submit(pending.id)
  assert(existsSync(join(parentDir, '青鸟')))
  assert.equal(sent[0].message.split('\n')[0], '整理清单')
})

test('无效位置、模型擅改位置、任务引用路径或多个位置均不能改道创建', async (t) => {
  const { app, save, root, state } = setup(t)
  await save()
  const request = (text, parentDir) =>
    app.propose('main', { kind: 'project', projectName: '青鸟', parentDir }, { text })
  const alternate = join(root, '其他')
  mkdirSync(alternate)
  await assert.rejects(request('新建项目青鸟', alternate), /父目录/)
  await assert.rejects(request(`新建项目青鸟，阅读 ${alternate} 的资料`, alternate), /父目录/)
  await assert.rejects(request(`在 ${alternate} 下新建项目青鸟`, root), /父目录/)
  await assert.rejects(request(`在 ${root}/不存在 下新建项目青鸟`), /父目录/)
  await assert.rejects(request(`在 ${root}/../ 下新建项目青鸟`), /父目录/)
  await assert.rejects(request(`新建项目青鸟，放在 ${root}，放到 ${alternate}`), /一个项目父目录/)
  assert.equal(state.workspaces.length, 1)
  assert.deepEqual((await app.snapshot()).drafts, [])
  assert(!existsSync(join(root, '青鸟')))
  assert(!existsSync(join(alternate, '青鸟')))
})

test('后置位置支持主目录、标点和位置标签，提交前复核实际路径', async (t) => {
  const { app, save, root } = setup(t)
  const home = process.env.HOME
  process.env.HOME = root
  t.after(() => { process.env.HOME = home })
  const parentDir = join(root, '资料')
  mkdirSync(parentDir)
  await save({ mode: 'confirm' })
  for (const text of ['新建项目晨星，放在 ~/资料 下。', '新建项目晨星，位置：~/资料']) {
    const pending = await app.propose('main', {
      kind: 'project', projectName: '晨星', parentDir: '~/资料',
    }, { text })
    assert.equal((await app.snapshot()).drafts.at(-1).parentDir, parentDir)
    if (text.endsWith('。')) await app.dismiss(pending.id)
  }
  const { drafts } = await app.snapshot()
  rmSync(parentDir, { recursive: true })
  symlinkSync(root, parentDir)
  await assert.rejects(app.submit(drafts[0].id), /父目录已变化/)
  assert(!existsSync(join(root, '晨星')))
})

test('父目录名本身以「里」结尾时不截短到同名前缀的其他目录', async (t) => {
  const { app, save, root } = setup(t)
  const parentDir = join(root, '千里')
  mkdirSync(parentDir)
  mkdirSync(join(root, '千'))
  await save()
  const text = `新建项目星，放在 ${parentDir}`
  await assert.rejects(app.propose('main', {
    kind: 'project', projectName: '星', parentDir: join(root, '千'),
  }, { text }), /不符/)
  await app.propose('main', { kind: 'project', projectName: '星' }, { text })
  assert(existsSync(join(parentDir, '星')))
  assert(!existsSync(join(root, '千', '星')))
})
