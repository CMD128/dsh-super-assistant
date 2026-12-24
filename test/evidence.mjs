import assert from 'node:assert/strict'
export async function evidence({ workspace, create, rpc, ask, model, snapshot, until, requests, page }) {
  const main = await create(await workspace('补证助理'), 'gw-assistant')
  const workspaceId = await workspace('验证项目')
  const sessionId = await create(workspaceId, 'standard')
  const settings = {
    main,
    mode: 'unrestricted',
    reportMode: 'board',
    sources: [],
    workspaces: [{ id: workspaceId, read: true, deliver: true }],
  }
  await rpc('gwAssistant/save', { settings, revision: (await snapshot()).revision })
  await page.goto(new URL('/?limits#gw-assistant-home', page.url()).href)
  await page.locator('.gw-nav').getByText('设置', { exact: true }).click()
  assert.equal(await page.getByLabel('最多补问次数').inputValue(), '3')
  await page.getByLabel('自动交办上限').selectOption('1')
  await page.getByLabel('每项跟进时限').selectOption('15')
  await page.getByLabel('验证项目默认持续推进').check()
  await page.getByText('保存设置', { exact: true }).click()
  await until(
    async () => (await snapshot()).settings.workspaces.some((w) => w.id === workspaceId && w.continuous),
    '保存默认持续推进',
  )
  assert.deepEqual((await snapshot()).settings.followUp, { questions: 3, minutes: 15, automatic: 1 })
  const body = '核实校样并给出验证依据'
  const marker = '【预算 5分钟 自动交办1次】交办' + body + '，这次只做一次'
  model.commands.unshift({
    marker,
    tool: 'assistant_draft',
    args: { kind: 'task', body, workspaceId, sessionId },
  })
  const first = requests.length
  await ask(main, marker)
  const task = await until(
    async () => (await snapshot()).tasks.find((t) => t.callerId === main && t.status === 'completed'),
    '缺少验证依据后获得补证',
  )
  assert.equal(task.follow.count, 1)
  assert.equal(task.questionLimit, 1)
  assert(Math.abs(task.follow.deadline - Date.now() - 300000) < 30000)
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  const budget = page.locator('.gw-task').getByText('补问 1/1 次 · 截止', { exact: false }).first()
  await budget.waitFor({ timeout: 7000 })
  const viewport = page.viewportSize()
  for (const width of [360, 412]) {
    await page.setViewportSize({ width, height: 820 })
    assert(await budget.evaluate((el) => el.scrollWidth <= el.clientWidth), '小屏完整显示补问次数和时限')
  }
  await page.setViewportSize(viewport)
  assert.match(task.detail, /7 项测试通过/)
  assert.match(task.detail, /校样已完成/)
  assert.equal((await snapshot()).tasks.filter((t) => t.callerId === main).length, 1)
  const { cursor } = await rpc('session/state', { sessionId })
  const { records } = await rpc('session/events', {
    address: { kind: 'session', sessionId },
    throughSeq: cursor,
  })
  const inputs = records.filter(
    (r) => r.event.type === 'user/message' && r.event.data.source.kind === 'agent-message',
  )
  assert.equal(inputs.length, 2)
  assert.match(JSON.stringify(inputs[1].event.data.content), /不要重新执行/)
  const follow = requests.slice(first).find((r) => JSON.stringify(r.messages).includes('只补充上一条交办'))
  assert(follow)
  assert.deepEqual(
    (follow.tools ?? []).map((t) => t.name),
    [],
  )
  const next = requests.length
  await ask(sessionId, '测试补问结束后工具恢复')
  await until(
    () =>
      requests
        .slice(next)
        .some((r) => r.tools?.some((t) => t.name === 'read') && r.tools?.some((t) => t.name === 'bash')),
    '常规轮次恢复工具',
  )
  console.log('PASS 原生会话只补问一次，单次指令覆盖持续推进，同一任务可追溯两份答复，预算设置生效')
}
