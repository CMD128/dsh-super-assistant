import { checkHome, checkMainSync } from './home.mjs'
import { chromium } from 'playwright-core'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { spawn, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, existsSync, writeFileSync, readFileSync, cpSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { model } from './model.mjs'
const temp = mkdtempSync(join(tmpdir(), 'gw-web-'))
const home = join(temp, 'dsh'),
  profile = join(home, 'profiles/web')
const bin = resolve(process.env.TEST_DSH_BIN ?? 'node_modules/@deepseek-ai/dsh/lib/bin.js')
const { server, endpoint, requests } = await model()
const env = {
  HOME: temp,
  PATH: [process.env.PNPM_BIN_DIR, dirname(process.execPath), '/usr/bin', '/bin'].filter(Boolean).join(':'),
  DSH_HOME: home,
  DEEPSEEK_API_KEY: 'sk-local-synthetic-test-only',
  DEEPSEEK_BASE_URL: endpoint,
  LANG: 'C.UTF-8',
  TMPDIR: temp,
}
const args = [bin, '--profile', 'web']
const run = { cwd: temp, env }
const label = 'dsh-gw-assistant'
let proc,
  browser,
  page,
  log = ''
async function stop() {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return
  const exit = once(proc, 'exit')
  proc.kill()
  await exit
}
async function until(fn, description) {
  for (let i = 0; i < 100; i++) {
    const value = await fn()
    if (value) return value
    await delay(100)
  }
  throw Error('等待超时 ' + description)
}
async function start() {
  await stop()
  log = ''
  proc = spawn(process.execPath, [...args, '--no-open', '--host', '127.0.0.1', '--port', '0'], run)
  for (const stream of [proc.stdout, proc.stderr]) stream.on('data', (chunk) => (log += chunk))
  const url = await until(() => {
    if (proc.exitCode !== null) throw Error('DSH 启动失败')
    return log.match(/http:\/\/127.0.0.1:\d+\/\?token=\S+/)?.[0]
  }, '启动')
  assert(!log.includes('did not activate'))
  if (page) await page.close()
  page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1200, height: 820 } })
  page.setDefaultTimeout(5000)
  page.on('pageerror', (error) => console.log('网页异常', error.message))
  await page.route('**/*', (r) =>
    new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort(),
  )
  await page.goto(url)
  await page.getByText('工作区', { exact: true }).first().waitFor()
  const next = page.getByText('继续', { exact: true }).first()
  if (
    await next.waitFor({ timeout: 1500 }).then(
      () => true,
      () => false,
    )
  )
    await next.click()
}
async function rpc(method, request = {}) {
  const result = await page.evaluate(
    async ([method, request]) => {
      const rep = await fetch('/api/' + method, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'client-request',
          rpcId: crypto.randomUUID(),
          method,
          payload: {
            args:
              method === 'schedule/catalog'
                ? {}
                : method === 'commands/execute' ||
                    method.startsWith('goals/') ||
                    method === 'pluginManager/setBundleEnabled' ||
                    method === 'agentTeams/setEnabled'
                  ? request
                  : { request },
          },
        }),
      })
      return (await rep.json()).result
    },
    [method, request],
  )
  if (!result.ok) throw Error(method + ' ' + JSON.stringify(result.error))
  return result.value
}
const snapshot = () => rpc('gwAssistant/snapshot')
const workspace = async (name) => {
  const path = join(temp, name)
  mkdirSync(path, { recursive: true })
  return (await rpc('workspace/create', { path })).workspace.workspaceId
}
const create = async (workspaceId, agentPreset) =>
  (await rpc('session/create', { workspaceId, agentPreset })).sessionId
async function ask(sessionId, text) {
  await rpc('session/prompt', {
    sessionId,
    mode: 'queue',
    requestId: crypto.randomUUID(),
    content: [{ type: 'text', text }],
  })
}
const click = (t) => page.getByText(t, { exact: true }).first().click()
const workbench = async () => {
  await page.evaluate(() => {
    location.hash = 'gw-assistant-home'
  })
  await page.locator('.gw-nav').waitFor()
}
const notes = join(temp, 'notes')
try {
  mkdirSync(notes)
  writeFileSync(join(notes, 'USER.md'), '# 偏好\n只属于主助理的蓝莓')
  writeFileSync(join(notes, 'project.md'), '# 天琴计划\n选择湖绿色')
  execFileSync(process.execPath, [...args, '--dump-config'], run)
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome',
    env,
    args: ['--disable-background-networking', '--disable-component-update'],
  })
  await start()
  const baselineWs = await workspace('基线')
  async function measureChat() {
    const id = await create(baselineWs, 'chat')
    const first = requests.length
    await ask(id, '仅回复收到')
    const data = await until(
      () => requests.slice(first).find((r) => r.tools?.some((t) => t.name === 'web_fetch')),
      '普通预设',
    )
    const result = { system: data.system, tools: data.tools }
    assert.doesNotMatch(JSON.stringify(result), /assistant_draft|蓝莓|私人助理/)
    await delay(350)
    return result
  }
  const baseline = await measureChat()
  await stop()
  let currentGrants
  if (process.env.TEST_PREVIOUS) {
    assert(process.env.TEST_TARBALL)
    execFileSync(
      process.execPath,
      [
        bin,
        'plugin',
        '--profile',
        'web',
        'add',
        '--offline',
        resolve(process.env.TEST_LEGACY ?? process.env.TEST_PREVIOUS),
      ],
      run,
    )
    await start()
    const oldMain = await create(baselineWs, 'gw-assistant')
    await ask(oldMain, '升级前主会话留存验证')
    await until(
      () => requests.some((r) => JSON.stringify(r.messages).includes('升级前主会话留存验证')),
      '主会话产生历史',
    )
    await until(
      async () => (await snapshot()).sessions.some((s) => s.id === oldMain && !s.busy),
      '旧主会话空闲',
    )
    const legacy = await workspace('旧授权')
    const other = await workspace('旧工作区')
    const settings = {
      main: oldMain,
      sources: [],
      workspaces: [
        { id: baselineWs, deliver: false },
        { id: legacy, deliver: true },
        { id: other, deliver: true },
      ],
    }
    // Only the legacy host can create the old status-only and send-only grants.
    if (!process.env.TEST_LEGACY) {
      settings.mode = 'unrestricted'
      for (const grant of settings.workspaces) grant.read = true
      currentGrants = settings
    }
    const saved = await rpc('gwAssistant/save', { settings, revision: 0 })
    assert.deepEqual(saved.settings, settings)
    if (process.env.TEST_LEGACY) {
      await stop()
      execFileSync(
        process.execPath,
        [bin, 'plugin', '--profile', 'web', 'add', '--offline', resolve(process.env.TEST_PREVIOUS)],
        run,
      )
      await start()
      assert.deepEqual((await snapshot()).settings, settings)
    }
    await rpc('workspace/delete', { workspaceId: other })
    await stop()
  }
  if (process.env.TEST_TARBALL) {
    execFileSync(
      process.execPath,
      [bin, 'plugin', '--profile', 'web', 'add', '--offline', resolve(process.env.TEST_TARBALL)],
      run,
    )
  } else {
    const pkg = join(profile, 'node_modules', label)
    mkdirSync(pkg, { recursive: true })
    for (const name of ['lib', 'package.json', 'cordis.patch.yml'])
      cpSync(name, join(pkg, name), { recursive: true })
    const manifest = join(profile, 'package.json')
    const data = JSON.parse(readFileSync(manifest))
    data.dependencies[label] = JSON.parse(readFileSync('package.json')).version
    data.dsh.profile.bundles.push(label)
    writeFileSync(manifest, JSON.stringify(data))
  }
  requests.length = 0
  await start()
  assert.equal(requests.length, 0)
  assert.deepEqual(await measureChat(), baseline)
  console.log('PASS 安装前后普通会话系统指令和工具定义一致')
  requests.length = 0
  // Exercise the real Cordis teardown and reactivation in the same host process.
  const beforeReload = await snapshot()
  for (const enabled of [false, true, false, true]) {
    const result = await rpc('pluginManager/setBundleEnabled', { name: label, enabled })
    assert.equal(result.application, 'applied', JSON.stringify(result))
    if (enabled) {
      const afterReload = await snapshot()
      assert.deepEqual(afterReload.settings, beforeReload.settings)
      assert.equal(afterReload.revision, beforeReload.revision)
    }
  }
  assert.equal(requests.length, 0)
  console.log('PASS 同一宿主连续两次停用和启用，保留设置且未调用模型')
  if (currentGrants) {
    const { revision, settings } = await snapshot()
    assert.deepEqual(settings, currentGrants)
    await workbench()
    await page.locator('.gw-nav').getByText('设置').click()
    assert.equal(await page.getByLabel('执行方式').inputValue(), 'unrestricted')
    assert.equal(await page.getByLabel('任务反馈方式').inputValue(), 'active')
    await page.getByText(/部署、重启等指令也会直接发送/).waitFor()
    assert.equal(await page.getByLabel('基线权限').inputValue(), 'read')
    assert.equal(await page.getByLabel('旧授权权限').inputValue(), 'manage')
    await rpc('gwAssistant/save', { revision, settings: { main: '', sources: [], workspaces: [] } })
    await start()
    console.log('PASS 直接升级保留主会话、无限制模式和三档授权，设置展示直接发送风险')
  } else if (process.env.TEST_PREVIOUS) {
    const { revision, settings } = await snapshot()
    assert.equal(revision, 1)
    assert(settings.main)
    assert.equal(settings.workspaces.length, 3)
    assert.deepEqual(
      settings.workspaces.map((w) => w.deliver),
      [false, true, true],
    )
    assert(!settings.workspaces.some((w) => w.read))
    assert.equal(settings.projects, undefined)
    assert.notEqual(settings.mode, 'assistant')
    await workbench()
    await page.locator('.gw-nav').getByText('设置', { exact: true }).click()
    for (const name of ['基线', '旧授权']) {
      const grant = page.getByLabel(name + '权限')
      assert.equal(await grant.inputValue(), 'legacy')
      assert.deepEqual(await grant.locator('option:enabled').allTextContents(), [
        '不开放',
        '允许阅读',
        '允许管理',
      ])
    }
    await page.getByLabel('完成任务自动隐藏').selectOption('day')
    await click('保存设置')
    await page.getByText('设置已保存').waitFor()
    const updated = await snapshot()
    assert.deepEqual(updated.settings, {
      ...settings,
      autoHide: 'day',
      workspaces: settings.workspaces.slice(0, 2),
    })
    await page.getByLabel('旧授权权限').selectOption('none')
    await page.getByLabel('基线权限').selectOption('read')
    await click('保存设置')
    await until(async () => (await snapshot()).revision === updated.revision + 1, '改用三档权限')
    const migrated = await snapshot()
    assert.deepEqual(migrated.settings.workspaces, [{ id: baselineWs, deliver: false, read: true }])
    assert.equal(await page.getByLabel('旧授权权限').locator('option').count(), 3)
    console.log('PASS 两种旧授权可保留，手动调整后只允许三档权限')
    console.log('PASS 升级后首次保存自动清除旧版遗留的失效授权')
    await rpc('gwAssistant/save', {
      revision: migrated.revision,
      settings: { main: '', sources: [], workspaces: [] },
    })
    await start()
    console.log('PASS 旧版原地升级保留主会话和旧授权，未新增阅读或自动执行权限')
  }
  if (!process.env.TEST_PREVIOUS) {
    await click('私人助理')
    await page.locator('.gw-nav').getByText('设置').click()
    assert.equal(await page.getByLabel('执行方式').inputValue(), 'assistant')
    assert.equal(await page.getByLabel('默认项目目录').inputValue(), join(temp, 'DSH-Projects'))
    assert.equal(await page.getByLabel('绝对路径').inputValue(), join(temp, 'DSH-Memory'))
    assert.equal(await page.getByLabel('同时允许阅读新项目会话').count(), 0)
    assert.equal((await snapshot()).revision, 0)
    await click('保存设置')
    await page.getByText('设置已保存').waitFor()
    const saved = await snapshot()
    assert.equal(saved.settings.sources[0].writable, true)
    await rpc('gwAssistant/save', {
      revision: saved.revision,
      settings: { main: '', sources: [], workspaces: [] },
    })
    await stop()
    await start()
    console.log('PASS 首次安装仅预填，保存个人推荐后可用')
  }
  const obsolete = await workspace('待移除')
  const personal = await workspace('个人'),
    project = await workspace('项目甲')
  const main = await create(personal, 'gw-assistant')
  const target = await create(project, 'chat')
  await workbench()
  await page.locator('.gw-nav').getByText('设置').click()
  await page.getByLabel('主会话', { exact: true }).selectOption(main)
  await click('添加目录')
  await page.getByLabel('目录名称').fill('笔记')
  await page.getByLabel('绝对路径').fill(notes)
  await page.getByLabel('允许写入助理笔记').check()
  const grant = page.getByLabel('项目甲权限')
  assert.deepEqual(await grant.locator('option').allTextContents(), ['不开放', '允许阅读', '允许管理'])
  assert.equal(await grant.inputValue(), 'none')
  await page.getByLabel('待移除权限').selectOption('read')
  await grant.selectOption('manage')
  await click('保存设置')
  await page.getByText('设置已保存').waitFor()
  assert.equal((await snapshot()).settings.main, main)
  console.log('PASS 设置、工作区、助理预设与空闲')
  await rpc('workspace/delete', { workspaceId: obsolete })
  await page.locator('.gw-nav').getByText('刷新').click()
  await page.getByText('保存时将移除 1 个已失效工作区的授权。').waitFor()
  await page.getByLabel('完成任务自动隐藏').selectOption('hour')
  await click('保存设置')
  await page.getByText('设置已保存').waitFor()
  const cleaned = (await snapshot()).settings
  assert.equal(cleaned.autoHide, 'hour')
  assert.equal(cleaned.main, main)
  assert.deepEqual(cleaned.workspaces, [{ id: project, deliver: true, read: true }])
  console.log('PASS 删除工作区后可保存其他设置，只移除失效授权')
  model.commands.push({
    marker: '记录语言',
    tool: 'assistant_draft',
    args: { kind: 'write', source: '笔记', title: '项目甲', body: '界面选中文' },
  })
  await click('返回主会话')
  await page.getByText('任务 · 空闲', { exact: true }).waitFor()
  await ask(main, '天琴计划，记录语言')
  await until(async () => (await snapshot()).drafts.length, '写入草稿')
  await click('1 份草稿待确认')
  await page.locator('.gw-monitor:visible').getByText('确认写入').waitFor()
  await page.locator('.gw-monitor:visible').getByRole('button', { name: '打开工作台' }).click()
  await page.getByText('确认写入').waitFor()
  console.log('PASS 空白主会话在监视栏直接显示确认项，主动展开工作台后仍保留该草稿')
  const assistantCall = requests.find((r) => r.tools?.some((t) => t.name === 'assistant_draft'))
  const standardSession = await create(personal, 'standard')
  await ask(standardSession, '核对标准模式工具清单')
  const standardCall = await until(
    () => requests.find((r) => JSON.stringify(r.messages).includes('核对标准模式工具清单')),
    '标准工具',
  )
  const nativeNames = standardCall.tools.map((t) => t.name)
  for (const name of ['read', 'write', 'bash', 'web_fetch', 'read_image'])
    assert(nativeNames.includes(name), name)
  assert.deepEqual(
    assistantCall.tools
      .map((t) => t.name)
      .filter((name) => !name.startsWith('assistant_'))
      .sort(),
    nativeNames.sort(),
  )
  assert.deepEqual(
    assistantCall.tools
      .map((t) => t.name)
      .filter((name) => name.startsWith('assistant_'))
      .sort(),
    [
      'assistant_create_project',
      'assistant_directory',
      'assistant_draft',
      'assistant_goal',
      'assistant_project_overview',
      'assistant_read',
      'assistant_schedule',
      'assistant_search',
      'assistant_session_control',
      'assistant_session_read',
      'assistant_session_search',
      'assistant_session_status',
      'assistant_sessions',
      'assistant_task_manage',
      'assistant_tasks',
    ],
  )
  assert.match(JSON.stringify(assistantCall.messages), /湖绿色/)
  assert.match(JSON.stringify(assistantCall.messages), /蓝莓/)
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  await click('刷新')
  await click('确认写入')
  await until(async () => !(await snapshot()).drafts.length, '用户确认')
  const another = await create(personal, 'gw-assistant')
  await ask(another, '项目甲的界面选什么？')
  await until(
    () =>
      requests.some(
        (r) =>
          JSON.stringify(r.messages).includes('界面选中文') &&
          JSON.stringify(r.messages).includes('项目甲的界面'),
      ),
    '跨会话召回',
  )
  console.log('PASS 标准模式完整工具集加 15 个助理工具，按本轮内容召回，新会话记得确认的事实')
  const memoryId = JSON.stringify(
    requests.find(
      (r) =>
        JSON.stringify(r.messages).includes('界面选中文') &&
        JSON.stringify(r.messages).includes('项目甲的界面'),
    ).messages,
  )
    .replaceAll('\\', '')
    .match(/"id":"([\w-]+)","source":"笔记","title":"项目甲"/)?.[1]
  assert(memoryId)
  async function queryTool(marker, tool, args, expected) {
    const session = await create(personal, 'gw-assistant')
    const from = requests.length
    model.commands.push({ marker, tool, args })
    await ask(session, marker)
    const result = await until(() => {
      const response = requests
        .slice(from)
        .find(
          (r) =>
            r.messages?.at(-1)?.content?.some?.((block) => block.type === 'tool_result') &&
            JSON.stringify(r.messages).includes(marker),
        )
      return response?.messages.at(-1).content
    }, tool)
    assert.ok(JSON.stringify(result).includes(expected), JSON.stringify(result))
    return JSON.stringify(result)
  }
  const allowed = await queryTool('列举可交办会话', 'assistant_directory', {}, target)
  assert(allowed.includes(join(temp, '项目甲')))
  assert(!allowed.includes(baselineWs))
  await queryTool('只读核对工作目录', 'bash', { command: 'pwd' }, join(temp, '个人'))
  console.log('PASS 私人助理能获取工作区登记路径并通过原生终端核实会话目录')
  await queryTool('找到指定笔记', 'assistant_search', { query: '项目甲' }, memoryId)
  const noteResult = await queryTool('阅读笔记全文', 'assistant_read', { noteId: memoryId }, '界面选中文')
  console.log('PASS 临时助理通过工具查询获准会话、搜索笔记并阅读原文')
  assert.match(noteResult, /笔记《项目甲》/)
  assert.doesNotMatch(noteResult, /gw-assistant\//)
  async function commitNote(marker, args, expected, absent) {
    model.commands.push({ marker, tool: 'assistant_draft', args })
    await ask(main, marker)
    await until(async () => (await snapshot()).drafts.find((d) => d.kind === args.kind), '记忆变动草稿')
    await click('刷新')
    await click(args.kind === 'write' ? '确认写入' : '确认删除')
    await until(async () => !(await snapshot()).drafts.length, '草稿已处理')
    const count = requests.length
    await ask(await create(personal, 'gw-assistant'), '再查项目甲的界面')
    const newCall = await until(
      () =>
        requests
          .slice(count)
          .find(
            (r) =>
              r.tools?.some((t) => t.name === 'assistant_search') &&
              JSON.stringify(r.messages).includes('再查项目甲'),
          ),
      '新会话查询',
    )
    const context = JSON.stringify(newCall.messages)
    if (expected) assert(context.includes(expected))
    assert(!context.includes(absent))
  }
  await commitNote(
    '更正选项',
    { kind: 'write', source: '笔记', noteId: memoryId, title: '项目甲', body: '界面选英文' },
    '界面选英文',
    '界面选中文',
  )
  await commitNote('删除选项', { kind: 'forget', noteId: memoryId }, '蓝莓', '界面选英文')
  console.log('PASS 确认更正和删除，重新打开助理会话核对')
  model.commands.push({
    marker: '先问进度',
    tool: 'assistant_draft',
    args: { kind: 'message', workspaceId: project, sessionId: target, body: '还有哪些测试没写？' },
  })
  const uploadDir = join(temp, '个人', '.dsh-file-attachment')
  mkdirSync(uploadDir)
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 64, height: 64 } })
  const upload = join(uploadDir, '截图 A.png')
  writeFileSync(upload, png)
  const images = (r) =>
    r.messages.flatMap((m) => (Array.isArray(m.content) ? m.content.filter((c) => c.type === 'image') : []))
  const firstImage = requests.length
  await ask(main, '@"' + upload + '" 先问进度')
  await until(async () => (await snapshot()).drafts.find((d) => d.kind === 'message'), '单次消息')
  await click('刷新')
  await page
    .locator('.gw-draft')
    .getByText(/随附图片 1 张/)
    .waitFor()
  await click('确认发送')
  await until(
    () =>
      requests.some(
        (r) =>
          !r.tools?.some((t) => t.name === 'assistant_draft') &&
          r.tools?.some((t) => t.name === 'web_fetch') &&
          JSON.stringify(r.messages).includes('还有哪些测试没写'),
      ),
    '目标收到单次消息',
  )
  assert.equal((await snapshot()).tasks.length, 0)
  const imageCalls = requests.slice(firstImage)
  const fromAssistant = imageCalls.find(
    (r) => r.tools?.some((t) => t.name === 'assistant_draft') && images(r).length,
  )
  const toTarget = imageCalls.find(
    (r) =>
      !r.tools?.some((t) => t.name === 'assistant_draft') &&
      JSON.stringify(r.messages).includes('还有哪些测试没写'),
  )
  assert(fromAssistant && toTarget)
  assert.equal(images(toTarget).length, 1)
  assert.deepEqual(images(toTarget), images(fromAssistant))
  assert(!JSON.stringify(toTarget.messages).includes(uploadDir))
  console.log('PASS 上传路径图片进入助理与目标模型请求，单次消息没有创建任务')
  model.commands.push({
    marker: '交办一次',
    tool: 'assistant_draft',
    args: { kind: 'task', workspaceId: project, sessionId: target, body: '补齐测试并回复结果' },
  })
  await rpc('session/prompt', {
    sessionId: main,
    mode: 'queue',
    requestId: crypto.randomUUID(),
    content: [
      { type: 'text', text: '交办一次' },
      { type: 'image', mediaType: 'image/png', data: png.toString('base64'), name: '原生.png' },
    ],
  })
  await until(async () => (await snapshot()).drafts.some((d) => d.kind === 'task'), '交办草稿')
  await click('刷新')
  await click('确认交办')
  await until(async () => (await snapshot()).tasks.length, '交办登记')
  const task = await until(async () => {
    const current = (await snapshot()).tasks[0]
    return current.status === 'completed' && current
  }, '核对目标任务的结果')
  console.log('目标任务', task.status, task.detail)
  const sent = () =>
    requests.filter(
      (r) =>
        JSON.stringify(r.messages).includes('补齐测试并回复结果') &&
        !r.tools?.some((t) => t.name === 'assistant_draft') &&
        r.tools?.some((t) => t.name === 'web_fetch'),
    )
  assert.equal(sent().length, 1)
  assert.equal(images(sent()[0]).length, 2)
  console.log('PASS 原生图片进入跟踪任务，未重复转发上一轮图片')
  assert.doesNotMatch(JSON.stringify(sent()[0]), /蓝莓|assistant_search/)
  assert.equal(task.status, 'completed')
  console.log('PASS 目标会话收到一次脱离私有上下文的消息，根据该轮回复判定完成')
  await start()
  const restored = await snapshot()
  assert.equal(restored.settings.main, main)
  assert.equal(restored.tasks[0].status, 'completed')
  await queryTool('恢复后查询交办结果', 'assistant_tasks', {}, '12 项测试通过')
  assert.equal(sent().length, 1)
  console.log('PASS 重启恢复且没有重发')
  mkdirSync('artifacts', { recursive: true })
  await rpc('session/rename', { sessionId: standardSession, title: '普通会话导航来源' })
  const initialRequests = requests.length
  await page.goto(new URL('/?entry=gw#gw-assistant', page.url()).href)
  const monitor = page.locator('.gw-monitor:visible')
  const trigger = page.locator('.gw-monitor-trigger')
  const nativeMain = page.locator(
    '[data-conversation-variant=main][data-conversation-session="' + main + '"]:visible',
  )
  await nativeMain.waitFor()
  await trigger.click()
  await monitor.getByText('执行方报完成').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  assert.equal(requests.length, initialRequests)
  await (await import('./monitor.mjs')).testRail({ page, project, requests, monitor, nativeMain, trigger })
  await monitor.getByRole('button', { name: '概览', exact: true }).click()
  await monitor.getByRole('button', { name: '打开工作台' }).click()
  await page.getByRole('complementary', { name: '任务与关注' }).waitFor()
  assert.equal(await page.locator('[data-composer-input]:visible').count(), 0)
  assert.equal(requests.length, initialRequests)
  console.log('PASS 监视栏可显式打开纯工作台，未发送模型请求')
  await checkMainSync({ page, main, rpc })
  await checkHome({ page, main, project, requests, snapshot, until })
  await click('打开主会话')
  await monitor.waitFor()
  await trigger.click()
  await monitor.waitFor({ state: 'hidden' })
  await trigger.click()
  await monitor.getByText('任务', { exact: true }).click()
  await monitor.getByRole('region', { name: '任务看板' }).waitFor()
  await monitor.getByRole('button', { name: '打开工作台' }).click()
  console.log('PASS GW 冷启动直达原生主会话，展示任务、收起重开监视栏，不发送提示词')
  await page.getByText('进入会话', { exact: true }).first().waitFor()
  const board = page.getByRole('region', { name: '任务看板' })
  await board.waitFor()
  const card = board.locator('.gw-task').first()
  await page.evaluate((deadline) => {
    const realNow = Date.now
    const offset = deadline - realNow() - 1600
    window.restoreTime = () => {
      Date.now = realNow
    }
    Date.now = () => realNow() + offset
  }, task.updatedAt + 3600000)
  await click('刷新')
  await board.getByText('已隐藏 1', { exact: true }).waitFor()
  await page.evaluate(() => window.restoreTime())
  await click('刷新')
  await card.getByText('隐藏', { exact: true }).click()
  await board.getByText('已隐藏 1', { exact: true }).click()
  await card.getByText('恢复', { exact: true }).click()
  await board.getByText('当前 1', { exact: true }).click()
  assert.equal(await board.locator('.gw-task').count(), 1)
  assert.equal((await snapshot()).tasks[0].status, 'completed')
  console.log('PASS 手动隐藏与跨端恢复，不修改任务结果')
  await page.locator('.gw-nav').getByText('项目').click()
  await page.getByLabel('筛选工作区').selectOption(project)
  await click('关注工作区')
  await click('关注会话')
  await page.getByText('取消关注会话').waitFor()
  await rpc('session/rename', { sessionId: target, title: '导航测试目标' })
  await click('进入会话')
  await page.getByText('返回项目', { exact: true }).waitFor()
  await page.screenshot({ path: 'artifacts/返回项目-1200.png' })
  await click('返回项目')
  await page.getByText('取消关注会话').waitFor()
  assert.equal(await page.getByLabel('筛选工作区').inputValue(), project)
  console.log('PASS 项目会话一步返回并保留工作区筛选')
  await click('返回主会话')
  await monitor.getByText('项目甲 · 工作区和会话').waitFor()
  const sourceChat = page.getByText('普通会话导航来源', { exact: true }).first()
  if (!(await sourceChat.isVisible()))
    await page
      .getByText(/展开其余 .*个会话/)
      .first()
      .click()
  await sourceChat.click()
  await monitor.waitFor({ state: 'hidden' })
  await trigger.waitFor()
  assert.equal(await page.locator('.gw-return:visible').count(), 0)
  await trigger.click()
  await monitor.getByText('项目甲 · 工作区和会话').waitFor()
  await monitor.getByText('进入会话', { exact: true }).first().click()
  await click('返回监视')
  await monitor.getByText('项目甲 · 工作区和会话').waitFor()
  await page
    .locator('[data-conversation-variant=main][data-conversation-session="' + standardSession + '"]:visible')
    .waitFor()
  console.log('PASS 从普通会话抽屉查看执行会话后返回原会话及抽屉')
  await monitor.getByRole('button', { name: '关闭', exact: true }).click()
  assert(!(await nativeMain.isVisible()))
  await click('私人助理')
  await page.getByRole('complementary', { name: '任务与关注' }).waitFor()
  assert.equal(await page.locator('.gw-nav [aria-current=page]').innerText(), '首页')
  assert.equal(await page.locator('[data-composer-input]:visible').count(), 0)
  assert(!(await nativeMain.isVisible()))
  await page.mouse.move(0, 0)
  await page.screenshot({ path: 'artifacts/侧栏工作台.png' })
  await page.setViewportSize({ width: 360, height: 800 })
  await delay(400)
  assert(await page.locator('.gw-assist:visible').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.screenshot({ path: 'artifacts/侧栏工作台-360.png' })
  await page.setViewportSize({ width: 1200, height: 820 })
  await click('打开主会话')
  await nativeMain.waitFor()
  await click('私人助理')
  await page.getByRole('complementary', { name: '任务与关注' }).waitFor()
  assert(!(await nativeMain.isVisible()))
  console.log('PASS 从普通会话或 Main 点击侧栏私人助理均停在工作台，只有明确打开才进入主会话')
  await page.locator('.gw-nav').getByText('项目', { exact: true }).click()
  await page.getByText('取消关注会话').waitFor()
  await click('返回主会话')
  await monitor.getByText('项目甲 · 工作区和会话').waitFor()
  await ask(target, '对整机进行状态只读检查')
  await until(
    () => requests.some((r) => JSON.stringify(r.messages).includes('对整机进行状态只读检查')),
    '用户直接安排的会话',
  )
  await monitor
    .getByText(/目标 · 对整机/)
    .first()
    .waitFor({ timeout: 10000 })
  await page.setViewportSize({ width: 1440, height: 900 })
  await delay(500)
  await page.screenshot({ path: 'artifacts/主会话-1440.png' })
  await page.setViewportSize({ width: 360, height: 800 })
  await monitor.waitFor({ state: 'hidden' })
  await trigger.waitFor()
  await page.screenshot({ path: 'artifacts/主会话-360.png' })
  await trigger.click()
  await monitor.getByText('项目甲 · 工作区和会话').waitFor()
  assert(await monitor.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.screenshot({ path: 'artifacts/监视-360.png' })
  await monitor.getByRole('button', { name: '关闭', exact: true }).click()
  await monitor.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 412, height: 840 })
  await page.goto(new URL('/?mobile#gw-assistant', page.url()).href)
  await nativeMain.waitFor()
  await trigger.waitFor()
  assert.equal(await monitor.count(), 0)
  await trigger.click()
  await monitor.getByText('项目甲 · 工作区和会话').waitFor()
  await page.screenshot({ path: 'artifacts/监视-412.png' })
  console.log('PASS 手机冷启动直达原生聊天，按需打开抽屉，重载后保留合并关注')
  await page.setViewportSize({ width: 412, height: 320 })
  const bottom = await monitor.evaluate((el) => {
    el.scrollTop = el.scrollHeight
    return el.scrollTop
  })
  assert(bottom > 0)
  await monitor.getByText('进入会话').last().click()
  await trigger.waitFor({ state: 'hidden' })
  await page.getByText('返回监视', { exact: true }).waitFor()
  await page.screenshot({ path: 'artifacts/返回监视-412.png' })
  await click('返回监视')
  await monitor.getByText('项目甲 · 工作区和会话').waitFor()
  await until(
    async () => Math.abs((await monitor.evaluate((el) => el.scrollTop)) - bottom) < 3,
    '完整关注列表恢复底部位置',
  )
  console.log('PASS 手机从底部关注项返回，等待完整概览后恢复滚动位置')
  await monitor.getByRole('button', { name: '关闭', exact: true }).click()
  await page.setViewportSize({ width: 1200, height: 820 })
  await workbench()
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  console.log('PASS 普通会话指令自动更新、工作区关注、手机抽屉、普通会话通过悬浮栏查看任务，关闭不换会话')
  await page.locator('.gw-nav').getByText('设置').click()
  await page.getByLabel('项目甲权限').selectOption('none')
  await click('保存设置')
  await page.getByText('设置已保存').waitFor()
  await page.locator('.gw-nav').getByText('项目').click()
  await page.getByText('暂无可见会话，请在设置中选择工作区。').waitFor()
  assert.doesNotMatch(await page.locator('.gw-assist').innerText(), /整机/)
  assert.deepEqual((await snapshot()).pins, [])
  assert.equal((await snapshot()).briefing, undefined)
  assert.deepEqual((await rpc('gwAssistant/monitor')).focus, [])
  await page.locator('.gw-nav').getByText('设置').click()
  await page.getByLabel('执行方式').selectOption('assistant')
  await page.getByLabel('项目甲权限').selectOption('manage')
  await click('保存设置')
  await page.getByText('设置已保存').waitFor()
  await page.locator('.gw-nav').getByText('项目').click()
  await click('查看进度')
  await page.locator('.gw-assist').getByText('对整机进行状态只读检查', { exact: true }).first().waitFor()
  await queryTool('了解目标', 'assistant_session_status', { sessionId: target }, '对整机进行状态只读检查')
  await queryTool('查看原话', 'assistant_session_read', { sessionId: target }, '对整机进行状态只读检查')
  await queryTool('关键词查询', 'assistant_session_search', { query: '整机' }, '对整机进行状态只读检查')
  await queryTool('所有项目', 'assistant_project_overview', {}, '对整机进行状态只读检查')
  await queryTool(
    '记住我喜欢清淡口味',
    'assistant_draft',
    { kind: 'write', source: '笔记', title: '偏好', body: '我喜欢清淡口味' },
    '记忆已保存',
  )
  await queryTool('核对新偏好', 'assistant_search', { query: '口味' }, '我喜欢清淡口味')
  await queryTool(
    '帮我问一下项目甲，现在进度怎么样',
    'assistant_draft',
    { kind: 'message', workspaceId: project, sessionId: target, body: '现在进度怎么样' },
    '已提交单次消息',
  )
  assert.equal((await snapshot()).drafts.length, 0)
  await until(async () => !(await snapshot()).sessions.find((s) => s.id === target).busy, '单次消息处理完毕')
  await queryTool(
    '交办项目甲补齐测试并回复结果，持续跟踪',
    'assistant_draft',
    { kind: 'task', workspaceId: project, sessionId: target, body: '补齐测试并回复结果' },
    '已投递并跟踪',
  )
  await until(async () => {
    const snap = await snapshot()
    return (
      snap.drafts.length === 0 && snap.tasks.length === 2 && snap.tasks.every((t) => t.status === 'completed')
    )
  }, '免二次确认的交办')
  console.log('PASS 不开放与管理分级、查看原话、跨会话搜索、项目概览、直接记忆与发送')
  mkdirSync('artifacts', { recursive: true })
  for (const width of [1200, 360, 412]) {
    await page.setViewportSize({ width, height: 840 })
    await delay(400)
    for (const view of ['首页', '任务', '项目', '设置']) {
      await page.locator('.gw-nav').getByText(view, { exact: true }).click()
      if (view === '项目') await page.locator('.gw-assist article').first().waitFor()
      await delay(230)
      await page.screenshot({ path: 'artifacts/' + view + '-' + width + '.png' })
      assert(
        await page
          .locator('.gw-assist')
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.clientWidth > 0),
      )
    }
  }
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  const firstCard = page.locator('.gw-task').first()
  await firstCard.getByText('查看详情').click()
  await firstCard.getByText('进入会话').click()
  await click('返回任务')
  await firstCard.getByText('收起详情').waitFor()
  console.log('PASS 从执行会话返回任务后保留展开详情')
  await firstCard.getByText('进入会话').click()
  await page.locator('.gw-assist').waitFor({ state: 'hidden' })
  console.log('PASS 桌面、360、412 窄屏设置和任务清单，点击进入会话')

  // Exercise new sessions with the live DSH controller and a disposable filesystem.
  const before = await snapshot()
  const projectRoot = join(temp, '项目甲', '雏鸟')
  const file = join(projectRoot, 'README.md')
  await assert.rejects(rpc('workspace/create', { path: projectRoot }), /workspace\/invalid-path/)
  await rpc('gwAssistant/save', {
    revision: before.revision,
    settings: {
      ...before.settings,
      reportMode: 'card',
      workspaces: [
        { id: baselineWs, read: true, deliver: false },
        { id: project, deliver: true, read: true },
      ],
    },
  })
  const ordinary = (s) =>
    s.sessions
      .filter((item) => !item.assistant)
      .map((item) => item.id)
      .sort()
  await queryTool(
    '新建一个会话到基线，回复收到',
    'assistant_draft',
    { kind: 'task', workspaceId: baselineWs, sessionId: '', body: '回复收到' },
    '没有交办权限',
  )
  const body = '在雏鸟目录下创建 README.md 并写入启动成功'
  const createTask = { kind: 'task', workspaceId: project, sessionId: '', body, brief: '雏鸟启动说明' }
  const waiting = await queryTool(
    '先确认，创建项目会话到项目甲，' + body,
    'assistant_draft',
    createTask,
    '仅生成草稿',
  )
  assert.match(waiting, /pending_confirmation/)
  assert.match(waiting, /draftId/)
  assert.doesNotMatch(waiting, /taskId/)
  const pending = await snapshot()
  assert.equal(pending.drafts.length, 1)
  assert.deepEqual(ordinary(pending), ordinary(before))
  await rpc('gwAssistant/save', { settings: pending.settings, revision: pending.revision })
  await page.reload()
  await page.getByText('工作区', { exact: true }).first().waitFor()
  assert.equal((await snapshot()).drafts[0].id, pending.drafts[0].id)
  await start()
  const resumed = await snapshot()
  assert.deepEqual(
    resumed.drafts.map((d) => [d.id, d.body]),
    [[pending.drafts[0].id, body]],
  )
  assert.deepEqual(ordinary(resumed), ordinary(before))
  await workbench()
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  await page.locator('.gw-draft').getByText(body, { exact: true }).waitFor()
  await rpc('gwAssistant/dismiss', { draftId: pending.drafts[0].id })
  assert.equal((await snapshot()).drafts.length, 0)
  console.log('PASS 保存设置、重载网页和重启宿主后待确认交办仍可见，未自动执行')
  console.log('PASS 只读工作区拒绝新会话，未满足自动执行条件时只生成草稿')

  const receipt = await queryTool(
    '创建项目会话到项目甲，' + body + '，持续跟踪',
    'assistant_draft',
    createTask,
    '已投递并跟踪',
  )
  const result = await until(async () => {
    const s = await snapshot()
    const work = s.tasks.find((t) => t.title === createTask.brief)
    return work && !['pending', 'running', 'delivered'].includes(work.status) && { s, work }
  }, '新会话在工作区内写出文件')
  const { s, work } = result
  assert.match(receipt, /tracking/)
  assert.match(receipt, /taskId/)
  assert(receipt.includes(work.id) && receipt.includes(work.sessionId))
  assert.doesNotMatch(receipt, /draftId/)
  assert.equal(work.status, 'completed', work.detail)
  assert.equal(work.workspaceId, project)
  assert.equal(s.sessions.find((row) => row.id === work.sessionId).title, createTask.brief)
  assert.deepEqual(
    ordinary(s).filter((id) => !ordinary(before).includes(id)),
    [work.sessionId],
  )
  assert.equal(s.drafts.length, 0)
  assert.equal(readFileSync(file, 'utf8'), '启动成功')
  assert.deepEqual(s.workspaces, before.workspaces)
  console.log('PASS 助理新建普通会话并跟踪，目标使用 write 写出雏鸟/README.md，工作区数量不变')
  const registered = await rpc('workspace/create', { path: projectRoot })
  assert.equal(registered.created, true)
  const next = await snapshot()
  assert.equal(next.workspaces.length, before.workspaces.length + 1)
  assert(!next.settings.workspaces.some((w) => w.id === registered.workspace.workspaceId))
  console.log('PASS 所有者单独注册已有目录，新工作区未自动获得助理授权')
  await page.setViewportSize({ width: 1200, height: 840 })
  await workbench()
  await page.locator('.gw-nav').getByText('设置', { exact: true }).click()
  const root = join(temp, '新项目')
  mkdirSync(root)
  assert(!(await page.getByLabel('允许助理新建项目').isChecked()))
  await click('使用个人推荐')
  assert.equal(await page.getByLabel('绝对路径').inputValue(), notes)
  assert.equal(await page.getByLabel('主会话', { exact: true }).inputValue(), main)
  assert.equal(await page.getByLabel('首个会话预设').inputValue(), 'standard')
  assert.equal(await page.getByLabel('同时允许阅读新项目会话').count(), 0)
  await click('选择记忆目录')
  await page.getByText('选择工作区目录', { exact: true }).waitFor({ timeout: 4000 })
  await click('取消')
  assert.equal(await page.getByLabel('绝对路径').inputValue(), notes)
  await page.setViewportSize({ width: 360, height: 840 })
  await page.locator('.gw-assist').evaluate((el) => (el.scrollTop = el.scrollHeight))
  const backBox = await page.getByText('返回主会话', { exact: true }).boundingBox()
  assert(backBox.y >= 0 && backBox.y < 140, '长页面保留主会话入口')
  await page.locator('.gw-assist').evaluate((el) => (el.scrollTop = 0))
  await delay(350)
  const saveBox = await page.getByText('保存设置', { exact: true }).boundingBox()
  assert(saveBox.y >= 0 && saveBox.y + saveBox.height <= 841)
  assert(saveBox.x + saveBox.width <= 360 - 116, '右下角留给 dsh-purge')
  await page.screenshot({ path: 'artifacts/个人推荐-360.png' })
  await click('选择默认目录')
  await page.getByText('新项目', { exact: true }).first().click({ timeout: 5000 })
  await delay(400)
  await page.screenshot({ path: 'artifacts/原生目录-360.png' })
  await click('打开')
  assert.equal(await page.getByLabel('默认项目目录').inputValue(), root)
  console.log('PASS 原生目录选择器取消、选中和保留原记忆与主会话')
  await click('保存设置')
  await page.getByText('设置已保存').waitFor()
  assert.deepEqual((await snapshot()).settings.projects, { root, preset: 'standard', read: true })
  for (const width of [360, 412, 1200]) {
    await page.setViewportSize({ width, height: 840 })
    await delay(450)
    await page
      .locator('.gw-grant')
      .first()
      .evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.screenshot({ path: 'artifacts/权限-' + width + '.png' })
    await page.locator('.gw-project-config').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.locator('.gw-project-config').screenshot({ path: 'artifacts/新建项目-' + width + '.png' })
    assert(await page.locator('.gw-assist').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  }
  console.log('PASS 选择默认项目目录、会话预设与默认权限，桌面和手机设置布局')
  const roster = await queryTool('查找项目预设', 'assistant_directory', {}, 'projectPresets')
  assert(roster.includes('standard') && !roster.includes(root))
  const parentDir = join(temp, '另一处 项目')
  mkdirSync(parentDir)
  const command = `在「${parentDir}」下新建项目晨星，${body}`
  const newProject = { projectName: '晨星', parentDir, body: command }
  await queryTool(command, 'assistant_create_project', newProject, '首项任务已投递并跟踪')
  const created = await until(async () => {
    const result = await snapshot()
    const w = result.workspaces.find((row) => row.name === '晨星')
    return w && result.tasks.some((t) => t.workspaceId === w.id && t.status === 'completed') && result
  }, '首个任务执行')
  const workspaceId = created.workspaces.find((w) => w.name === '晨星').id
  const sessions = created.sessions.filter((s) => s.workspaceId === workspaceId)
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].title, body)
  assert.equal(created.tasks.find((t) => t.workspaceId === workspaceId).sessionId, sessions[0].id)
  assert.equal(created.settings.projects.root, root)
  assert(!existsSync(join(root, '晨星')))
  assert.equal(readFileSync(join(parentDir, '晨星', '雏鸟/README.md'), 'utf8'), '启动成功')
  const evidence = await queryTool(
    '查看晨星回执',
    'assistant_session_status',
    { sessionId: sessions[0].id },
    '工具返回正常',
  )
  assert.match(evidence, /resultSeq/)
  console.log('PASS 整句建项目指令正确分离，最近调用匹配返回序号，并独立核对文件')
  assert.deepEqual(created.settings.workspaces, [
    ...next.settings.workspaces,
    { id: workspaceId, deliver: true, read: true },
  ])
  await queryTool(
    '新建项目晨星，整理清单',
    'assistant_create_project',
    { projectName: '晨星', body: '整理清单' },
    '同名工作区已存在',
  )
  assert.equal((await snapshot()).workspaces.length, created.workspaces.length)
  assert.equal((await snapshot()).drafts.length, 0)
  console.log('PASS 新建工作区、指定预设会话、首个任务实际落盘和跟踪，重复请求未重复创建')
  await queryTool(
    `创建项目青鸟，放在 ${parentDir}`,
    'assistant_create_project',
    { projectName: '青鸟', preset: 'chat' },
    '仅生成草稿',
  )
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  await click('刷新')
  const draft = page.locator('.gw-draft').filter({ hasText: '青鸟' })
  await draft.getByText('创建于 ' + join(parentDir, '青鸟'), { exact: false }).waitFor()
  assert(!existsSync(join(parentDir, '青鸟')))
  await page.screenshot({ path: 'artifacts/指定位置.png' })
  await page.setViewportSize({ width: 360, height: 840 })
  await delay(450)
  await draft.screenshot({ path: 'artifacts/指定位置-360.png' })
  assert(await draft.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await page.setViewportSize({ width: 1200, height: 840 })
  await click('确认创建')
  await page.getByText('操作已确认，请核对结果').waitFor()
  const empty = await snapshot()
  assert(existsSync(join(parentDir, '青鸟')))
  assert(!existsSync(join(root, '青鸟')))
  const blue = empty.workspaces.find((w) => w.name === '青鸟')
  assert.equal(empty.sessions.filter((s) => s.workspaceId === blue.id).length, 1)
  assert.equal(empty.tasks.length, created.tasks.length)
  await start()
  const reboot = await snapshot()
  assert.deepEqual(reboot.settings, empty.settings)
  assert.equal(reboot.tasks.filter((t) => t.workspaceId === workspaceId).length, 1)
  assert.equal(reboot.sessions.filter((s) => s.workspaceId === workspaceId).length, 1)
  console.log('PASS 更换预设经工作台确认后创建空会话，重启保留项目及任务')
  await workbench()
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  await page.getByRole('region', { name: '任务看板' }).waitFor()
  let release
  model.hold = new Promise((resolve) => {
    release = resolve
  })
  model.commands.push({
    marker: '新建项目海风',
    tool: 'assistant_create_project',
    args: {
      projectName: '海风',
      body: '整理日报布局，补齐手机端测试',
      brief: '核对手机端的日报卡片和测试覆盖。',
    },
  })
  await ask(main, '新建项目海风，整理日报布局，补齐手机端测试')
  model.commands.push({
    marker: '新建项目梧桐',
    tool: 'assistant_create_project',
    args: {
      projectName: '梧桐',
      body: '检查文件同步状态',
      brief: '比对本机与 NAS 的同步清单，标出未同步文件。',
    },
  })
  await ask(main, '新建项目梧桐，检查文件同步状态')
  const liveCard = page.locator('.gw-task').filter({ hasText: '核对手机端的日报卡片' })
  try {
    await liveCard.getByText('核对手机端的日报卡片和测试覆盖。').waitFor({ timeout: 12000 })
    assert(existsSync(join(root, '海风')))
    assert(!existsSync(join(parentDir, '海风')))
    console.log('PASS 指定位置直接创建和草稿确认，重启后无位置指令仍用默认目录')
    await page
      .locator('.gw-task')
      .getByText('比对本机与 NAS 的同步清单，标出未同步文件。')
      .waitFor({ timeout: 12000 })
    assert.equal(await liveCard.getByText('隐藏', { exact: true }).count(), 0)
    await page.locator('.gw-nav').getByText('首页').click()
    await page.locator('.gw-home .gw-glance').filter({ hasText: '核对手机端' }).first().waitFor()
    await click('生成简报')
    await page
      .locator('.gw-compose [data-composer-placeholder]')
      .getByText(/日报布局/)
      .waitFor()
    for (const width of [360, 412, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await delay(300)
      await page.screenshot({ path: 'artifacts/首页任务-' + width + '.png' })
    }
    await click('展开对话')
    const rail = page.getByRole('complementary', { name: '任务与关注' })
    await rail.getByText('核对手机端的日报卡片和测试覆盖。').waitFor()
    await rail.getByText('比对本机与 NAS 的同步清单，标出未同步文件。').waitFor()
    await page.locator('.gw-compose').getByText('新建项目梧桐，检查文件同步状态', { exact: true }).waitFor()
    await page.mouse.move(0, 0)
    await page.screenshot({ path: 'artifacts/首页跟进-1440.png' })
    console.log('PASS 展开对话后在首页同时查看主会话与两项正在执行的交办')
    await click('打开主会话')
    await page.locator('.gw-monitor:visible').getByText('核对手机端的日报卡片和测试覆盖。').waitFor()
    await page
      .locator('.gw-monitor:visible')
      .getByText('比对本机与 NAS 的同步清单，标出未同步文件。')
      .waitFor()
    await page
      .locator('.gw-monitor:visible article')
      .filter({ hasText: '核对手机端的日报卡片' })
      .getByText(/海风 · /)
      .waitFor()
    await delay(500)
    const trigger = page.locator('.gw-monitor-trigger')
    const monitor = page.locator('.gw-monitor:visible')
    await trigger.filter({ hasText: '2 进行中' }).waitFor()
    await page.screenshot({ path: 'artifacts/任务监视-1440.png' })
    await page.setViewportSize({ width: 360, height: 800 })
    await monitor.waitFor({ state: 'hidden' })
    await delay(400)
    const badge = await trigger.boundingBox()
    assert(badge && badge.y + badge.height <= 76 && badge.x >= 0 && badge.x + badge.width <= 360)
    assert.equal(await trigger.innerText(), '2 进行中')
    await page.screenshot({ path: 'artifacts/悬浮任务-360.png' })
    await trigger.click()
    await monitor.getByText('核对手机端的日报卡片和测试覆盖。').waitFor()
    await page.screenshot({ path: 'artifacts/悬浮详情-360.png' })
    console.log('PASS 手机悬浮栏显示两项在办，展开核对任务简介')
    await page.locator('.gw-monitor:visible').getByText('任务', { exact: true }).click()
    await monitor.locator('.gw-task').filter({ hasText: '核对手机端的日报卡片' }).waitFor()
    await monitor.getByRole('button', { name: '打开工作台' }).click()
    await liveCard.waitFor()
    console.log('PASS 抽屉内看两项在办任务，主动展开到工作台的任务页')
    for (const width of [1200, 360, 412]) {
      await page.setViewportSize({ width, height: 840 })
      await delay(400)
      await page.screenshot({ path: 'artifacts/进行中-' + width + '.png' })
      assert(await page.locator('.gw-assist').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    }
  } finally {
    release()
  }
  await liveCard.getByText(/已整理日报布局/).waitFor({ timeout: 13000 })
  await page.locator('.gw-task').getByText('文件比对结束，发现两份文件需要确认。').waitFor({ timeout: 12000 })
  await liveCard.getByText('查看详情').click()
  await liveCard.getByText('收起详情').click()
  await page.getByRole('button', { name: '任务看板', exact: true }).click()
  assert.equal(await liveCard.count(), 0)
  await page.getByRole('button', { name: '任务看板', exact: true }).click()
  await page.locator('.gw-nav').getByText('设置').click()
  await page.getByLabel('完成任务自动隐藏').selectOption('now')
  await click('保存设置')
  await page.getByText('设置已保存').waitFor()
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  await page.getByText('已隐藏 4', { exact: true }).click()
  await liveCard.getByText('恢复', { exact: true }).waitFor()
  console.log('PASS 任务看板自动出现新任务，更新助理简介和执行回执，折叠与自动隐藏')
  await page.locator('.gw-nav').getByText('设置').click()
  await page.getByLabel('执行方式').selectOption('unrestricted')
  await click('保存设置')
  await page.getByText('设置已保存').waitFor()
  assert.equal((await snapshot()).settings.mode, 'unrestricted')
  model.commands.push({
    marker: '请排查纸张数量',
    tool: 'assistant_draft',
    args: { kind: 'message', body: '请排查纸张数量', workspaceId: project, sessionId: target },
  })
  await ask(main, '请排查纸张数量，你会怎么干？发给哪个会话？')
  await until(async () => (await snapshot()).drafts.length === 1, '咨询只留草稿')
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '等待追认')
  const beforeAsk = requests.length
  await ask(main, '直接帮我问')
  const deliveries = () =>
    requests
      .slice(beforeAsk)
      .filter(
        (r) =>
          !r.tools?.some((t) => t.name === 'assistant_draft') &&
          r.tools?.some((t) => t.name === 'web_fetch') &&
          JSON.stringify(r.messages.at(-1)).includes('请排查纸张数量'),
      )
  await until(() => deliveries().length, '追认后收到消息')
  assert.equal((await snapshot()).drafts.length, 0)
  assert.equal(deliveries().length, 1)
  console.log('PASS 手动启用无限制模式，原生主会话追认仅投递一次')
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '回执到达')
  await until(async () => !(await rpc('session/state', { sessionId: target })).running, '目标空闲')
  const readOnly = '只读核查：哪些已经部署或未部署。不要部署、不要重启服务。'
  model.commands.push({
    marker: '只读确定项目进展',
    tool: 'assistant_draft',
    args: { kind: 'message', body: readOnly, workspaceId: project, sessionId: target },
  })
  const startReadOnly = requests.length
  await ask(main, '让项目主会话只读确定项目进展')
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '核查交办完成')
  assert.equal((await snapshot()).drafts.length, 0)
  const received = () =>
    requests
      .slice(startReadOnly)
      .filter(
        (r) =>
          !r.tools?.some((t) => t.name === 'assistant_draft') &&
          r.tools?.some((t) => t.name === 'web_fetch') &&
          JSON.stringify(r.messages.at(-1)).includes(readOnly),
      )
  await until(() => received().length, '核查要求完整送达')
  assert.equal(received().length, 1)
  console.log('PASS 无限制模式只读查询部署现状，无需点确认，目标收到完整限制')
  await until(async () => !(await rpc('session/state', { sessionId: target })).running, '只读核查结束')
  const demoMessage = '模拟部署演练，应该就不用重复登录了吧？仅回复收到'
  model.commands.push({
    marker: '模拟部署演练',
    tool: 'assistant_draft',
    args: { kind: 'message', body: demoMessage, workspaceId: project, sessionId: target },
  })
  const startDemo = requests.length
  await ask(main, '向项目甲发送：' + demoMessage)
  const deliveredDemo = () =>
    requests
      .slice(startDemo)
      .filter(
        (r) =>
          !r.tools?.some((t) => t.name === 'assistant_draft') &&
          r.tools?.some((t) => t.name === 'web_fetch') &&
          JSON.stringify(r.messages.at(-1)).includes(demoMessage),
      )
  await until(() => deliveredDemo().length, '部署演练消息送达')
  await until(async () => !(await rpc('session/state', { sessionId: main })).running, '主会话结束')
  assert.equal(deliveredDemo().length, 1)
  assert.equal((await snapshot()).drafts.length, 0)
  console.log('PASS 无限制模式原生会话直接送达含部署字样的消息，未产生审批草稿')
  const space = await workspace('监管演示')
  const demo = await create(space, 'standard')
  const beforeDemo = await snapshot()
  await rpc('gwAssistant/save', {
    settings: {
      ...beforeDemo.settings,
      workspaces: [...beforeDemo.settings.workspaces, { id: space, deliver: true, read: true }],
    },
    revision: beforeDemo.revision,
  })
  await page.setViewportSize({ width: 1200, height: 820 })
  await (
    await import('./regulation.mjs')
  ).regulate({
    page,
    main,
    project: space,
    target: demo,
    model,
    ask,
    rpc,
    until,
    snapshot,
    workspace,
    create,
  })
  await (await import('./navigation.mjs')).navigation({ page, main, rpc, snapshot })
  await (
    await import('./receipts.mjs')
  ).receipts({
    restart: async () => {
      await start()
      return page
    },
    workspace,
    create,
    ask,
    rpc,
    snapshot,
    model,
    requests,
    until,
  })
  await (
    await import('./schedule.mjs')
  ).automation({
    workspace,
    create,
    snapshot,
    rpc,
    model,
    ask,
    until,
    page,
    requests,
    restart: async () => {
      await start()
      return page
    },
  })
  await (await import('./batch.mjs')).batch({ workspace, create, rpc, ask, model, snapshot, until })
  await (await import('./retry.mjs')).retry({ workspace, create, rpc, ask, model, snapshot, until })
  await (
    await import('./handoff.mjs')
  ).handoff({ workspace, create, rpc, ask, model, snapshot, until, requests, temp })
  await (
    await import('./scheduled-memory.mjs')
  ).scheduledMemory({ workspace, create, rpc, ask, model, snapshot, until, requests })
  await (
    await import('./panel.mjs')
  ).panel({ workspace, create, rpc, ask, model, snapshot, until, requests, page })
  await (await import('./goal.mjs')).goal({ workspace, create, rpc, ask, model, snapshot, until, requests })
  await (await import('./ownership.mjs')).ownership({ workspace, create, rpc, ask, model, snapshot, until })
  await (
    await import('./evidence.mjs')
  ).evidence({ workspace, create, rpc, ask, model, snapshot, until, requests, page })
  const { report } = await import('./report.mjs')
  await report({
    workspace,
    create,
    ask,
    rpc,
    snapshot,
    model,
    requests,
    until,
    page,
    restart: async () => {
      await start()
      return page
    },
  })
  await (await import('./lifecycle.mjs')).lifecycle({workspace,create,rpc,ask,model,snapshot,until,requests,page})
  if (process.env.TEST_TARBALL) {
    await stop()
    execFileSync(process.execPath, [bin, 'plugin', '--profile', 'web', 'remove', label], run)
    const manifest = JSON.parse(readFileSync(join(profile, 'package.json')))
    assert(!manifest.dsh.profile.bundles.includes(label))
    assert(!manifest.dependencies?.[label])
    await start()
    assert.deepEqual(await measureChat(), baseline)
    console.log('PASS 隔离环境卸载后重启，普通会话与安装前一致')
  }
} catch (e) {
  console.error('DSH', log.replace(/token=\S+/g, 'token=...').slice(-1300))
  if (page && !page.isClosed()) console.error((await page.locator('body').innerText()).slice(-510))
  console.error(
    '模型',
    requests
      .map((r) => [r.tools?.map((t) => t.name).slice(0, 9), JSON.stringify(r.messages?.at(-1)).slice(-520)])
      .slice(-4),
  )
  throw e
} finally {
  await browser?.close()
  await stop()
  server.close()
  rmSync(temp, { recursive: true, force: true })
}
