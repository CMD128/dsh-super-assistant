import assert from 'node:assert/strict'
export async function panel({ workspace, create, rpc, ask, model, snapshot, until, requests, page }) {
  const main = await create(await workspace('面板助理'), 'gw-assistant')
  const project = await workspace('周报项目')
  const target = await create(project, 'standard')
  const settings = {
    main,
    mode: 'unrestricted',
    reportMode: 'card',
    sources: [],
    workspaces: [{ id: project, read: true, deliver: true }],
  }
  await rpc('gwAssistant/save', { settings, revision: (await snapshot()).revision })
  await rpc('session/rename', { sessionId: target, title: '日报设计' })
  await rpc('session/rename', { sessionId: main, title: '主会话' })
  await rpc('agentTeams/setEnabled', { agentId: main, enabled: true })
  const marker = '并列任务验收'
  model.commands.unshift({
    marker,
    tool: 'team_task_create',
    args: { subject: '核对原生清单', description: '检查两个分区是否同时显示' },
  })
  await ask(main, marker)
  await until(
    () => requests.some((r) => JSON.stringify(r.messages.at(-1)).includes('核对原生清单')),
    '原生共享任务',
  )
  const dispatch = '交办周报整理'
  model.commands.unshift({
    marker: dispatch,
    tool: 'assistant_draft',
    args: {
      kind: 'task',
      workspaceId: project,
      sessionId: target,
      body: '整理日报布局',
      brief: '整理日报布局',
    },
  })
  await ask(main, dispatch)
  const task = await until(
    async () =>
      (await snapshot()).tasks.find(
        (t) => t.sessionId === target && (t.answered || t.status === 'completed'),
      ),
    '交办已答复',
  )
  await page.goto(new URL('/?panel#gw-assistant-home', page.url()).href)
  await page.locator('.gw-nav').getByText('设置').click()
  await page.getByLabel('任务反馈方式').selectOption('digest')
  await page.getByLabel('汇报日期').selectOption('1')
  await page.getByLabel('汇报时间').fill('10:35')
  await page.getByLabel('启用免打扰').check()
  await page.getByLabel('免打扰结束').fill('08:05')
  await page.getByLabel('执行失败时仍提醒').uncheck()
  await page.getByRole('button', { name: '保存设置' }).click()
  const saved = await until(async () => {
    const { settings: s } = await snapshot()
    return s.reportMode === 'digest' && s
  }, '汇报设置已保存')
  assert.deepEqual(saved.digest, { day: 1, time: '10:35' })
  assert.deepEqual(saved.quietHours, { start: '22:00', end: '08:05', failures: false, decisions: true })
  console.log('PASS 每周汇报与跨午夜免打扰设置可保存')
  await page.setViewportSize({ width: 1500, height: 840 })
  await page.goto(new URL('/?native#gw-assistant', page.url()).href)
  const toggle = page.locator('[data-session-panel-toggle]:visible').first()
  const group = page.locator('[data-session-panel-activities="gw-assistant-tasks"]:visible')
  const shared = page.locator('[data-session-panel-activities="shared-tasks"]:visible')
  const row = group.locator('[data-activity-item="' + task.id + '"]')
  const chat = (id) =>
    page.locator('[data-conversation-variant=main][data-conversation-session="' + id + '"]:visible')
  const input = chat(main).locator('[data-composer-input]')
  const draft = '这条草稿只留在主会话'
  const show = async () => {
    await toggle.waitFor()
    if (!(await page.locator('[data-session-panel]:visible').count())) await toggle.click()
    await row.waitFor()
    // Wait for DSH to finish sliding the panel in before Playwright scrolls to the row.
    await page.locator('[data-session-panel-motion]:visible').waitFor({ state: 'hidden' })
  }
  const expand = async () => {
    if (!(await row.locator('.gw-panel-detail').isVisible()))
      await row.locator('[data-expanded]').first().click()
    await row.locator('.gw-panel-detail').waitFor()
    assert.match(await row.innerText(), /8 项测试通过|已整理日报布局/)
  }
  const n = requests.length
  await input.fill(draft)
  for (const width of [1500, 360, 412]) {
    await page.setViewportSize({ width, height: 840 })
    if (width < 1500) {
      await page.goto(new URL('/?panel=' + width + '#gw-assistant', page.url()).href)
      await chat(main).waitFor()
    }
    await page.waitForTimeout(400)
    await show()
    await shared.getByText('核对原生清单').first().waitFor()
    await expand()
    await row.getByText('进入会话').waitFor()
    assert.equal(await input.innerText(), draft)
    const item = (await snapshot()).tasks.find((t) => t.id === task.id)
    assert.notEqual(item.seen, item.receipt)
    assert(
      await row.evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1,
      ),
    )
    assert(
      await page
        .locator('[data-session-panel]:visible')
        .evaluate((el) => el.getBoundingClientRect().left >= 0),
    )
    await page.screenshot({ path: 'artifacts/原生交办-' + width + '.png' })
    console.log('PASS ' + width + ' 原生共享任务和助理交办并列，展开不跳转、不清草稿、不改已读')
  }
  await page.setViewportSize({ width: 1500, height: 840 })
  await page.goto(new URL('/?reopen#gw-assistant', page.url()).href)
  await chat(main).waitFor()
  await show()
  await expand()
  assert.equal(await row.count(), 1)
  assert.equal(await input.innerText(), draft)
  // A failed monitor refresh must drop stale rows, then a new sync can restore them.
  await page.route('**/api/gwAssistant/monitor', (route) => route.abort(), { times: 1 })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await group.waitFor({ state: 'hidden' })
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await show()
  await expand()
  assert.equal(await row.count(), 1)
  await row.getByText('进入会话').click()
  await chat(target).waitFor()
  await show()
  await expand()
  assert.equal(await row.getByText('进入会话').count(), 0)
  await shared.waitFor({ state: 'hidden' })
  await rpc('gwAssistant/save', { revision: (await snapshot()).revision, settings: { ...saved, main: '' } })
  await page.reload()
  await chat(target).waitFor()
  await show()
  await rpc('gwAssistant/setHidden', { taskId: task.id, hidden: true })
  await group.waitFor({ state: 'hidden' })
  await rpc('gwAssistant/setHidden', { taskId: task.id, hidden: false })
  await show()
  await rpc('gwAssistant/save', {
    revision: (await snapshot()).revision,
    settings: { ...settings, workspaces: [] },
  })
  await group.waitFor({ state: 'hidden' })
  assert.equal(requests.length, n)
  console.log('PASS 刷新、进入目标、隐藏、恢复与撤权后面板同步，全程未增加模型请求')
}
