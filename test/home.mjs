import assert from 'node:assert/strict'
export async function checkHome({ page, main, project, requests, snapshot, until }) {
  const nav = (name) => page.locator('.gw-nav').getByText(name, { exact: true }).click()
  const click = (name) => page.getByText(name, { exact: true }).first().click()
  const input = page.locator('.gw-compose [data-composer-input]')
  const chat = page.locator('.gw-home [data-conversation-variant="embedded"]:visible')
  const prompt = '请只回复首页原生消息已收到'
  assert.equal(
    await page.locator('.gw-compose [data-conversation-session]').getAttribute('data-conversation-session'),
    main,
  )
  await input.fill(prompt)
  await nav('项目')
  const hold = Promise.withResolvers()
  let started = false
  await page.route(
    '**/api/gwAssistant/overview',
    async (r) => {
      started = true
      await hold.promise
      await r.continue()
    },
    { times: 1 },
  )
  try {
    await click('查看进度')
    await until(() => started, '延迟查询')
    await nav('首页')
    await input.waitFor()
    assert.match(await input.innerText(), new RegExp(prompt))
  } finally {
    hold.resolve()
  }
  console.log('PASS 详情请求未返回时切回首页，主会话草稿保留')
  await page.goto(new URL('/?draft=1#gw-assistant-home', page.url()).href)
  await input.waitFor()
  assert.match(await input.innerText(), new RegExp(prompt))
  await page.route(
    '**/api/session/prompt',
    (r) => {
      const payload = r.request().postDataJSON()
      payload.payload.args.request.sessionId = 'session-' + crypto.randomUUID()
      return r.continue({ postData: JSON.stringify(payload) })
    },
    { times: 1 },
  )
  const rejected = page.waitForResponse('**/api/session/prompt')
  await input.press('Enter')
  await rejected
  await page.locator('.gw-compose [data-phase=plain][contenteditable]').waitFor()
  assert.match(await input.innerText(), new RegExp(prompt))
  await input.press('Enter')
  await chat.getByText(prompt, { exact: true }).waitFor()
  await chat.getByText('首页消息已收到。', { exact: true }).waitFor()
  assert.equal(await chat.getAttribute('data-conversation-session'), main)
  assert(await page.locator('.gw-nav').isVisible())
  assert(await page.getByText('关注与分组', { exact: true }).isVisible())
  await until(
    () => requests.some((r) => r.tools && JSON.stringify(r.messages.at(-1)).includes(prompt)),
    '提交',
  )
  assert.equal(
    requests.filter((r) => r.tools && JSON.stringify(r.messages.at(-1)).includes(prompt)).length,
    1,
  )
  console.log('PASS 刷新保留原生草稿，拒绝后留在首页，重新发送一次在首页展开主会话和回复')
  const reply = chat.getByText('首页消息已收到。', { exact: true })
  const overview = page.getByRole('complementary', { name: '任务与关注' })
  const follow = '请继续说明下一步安排'
  await input.fill(follow)
  await click('收起对话')
  assert.equal(await reply.count(), 0)
  assert.equal(await input.innerText(), follow)
  await click('展开对话')
  await reply.waitFor()
  await nav('项目')
  await nav('首页')
  await reply.waitFor()
  assert.equal(await input.innerText(), follow)
  await input.press('Enter')
  const latest = chat.getByText('下一步先核对项目进度。', { exact: true })
  await latest.waitFor()
  console.log('PASS 收起、展开、切页保留主会话草稿，在首页继续第二轮对话')
  for (const width of [1440, 360, 412]) {
    await page.setViewportSize({ width, height: 820 })
    // DSH's off-canvas sidebar ignores pointer events while it slides out.
    await page.waitForTimeout(350)
    await page.evaluate(async () => {
      const transitions = document.getAnimations().filter((a) => a instanceof CSSTransition)
      await Promise.allSettled(transitions.map((a) => a.finished))
    })
    const narrow = width < 800
    await until(async () => (await overview.isVisible()) !== narrow, '监视区布局')
    const unobscured = (locator) =>
      locator.evaluate((node) => {
        const rect = node.getBoundingClientRect()
        return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
      })
    const withinPanel = async () => {
      const box = await input.boundingBox()
      const nav = await page.locator('.gw-nav').boundingBox()
      return (
        box &&
        nav &&
        box.width > width * 0.48 &&
        box.y > nav.y &&
        box.y + box.height < page.viewportSize().height &&
        (await unobscured(input)) &&
        (await unobscured(latest)) &&
        (await unobscured(page.locator('.gw-nav .gw-selected'))) &&
        (await page
          .locator('.gw-assist:visible')
          .first()
          .evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
      )
    }
    await until(withinPanel, '对话和导航均在屏内')
    await page.mouse.move(0, 0)
    await page.screenshot({ path: 'artifacts/首页对话-' + width + '.png' })
    if (narrow) {
      await click('展开监视')
      await overview.waitFor()
      await until(withinPanel, '监视区不遮挡输入框')
      await page.mouse.move(0, 0)
      await page.screenshot({ path: 'artifacts/首页监视-' + width + '.png' })
      if (width === 360) {
        await page.setViewportSize({ width, height: 420 })
        await until(withinPanel, '短屏可见最近回复、导航和输入框')
        await page.screenshot({ path: 'artifacts/首页短屏-360.png' })
      }
      await click('收起监视')
    }
  }
  await page.setViewportSize({ width: 1200, height: 820 })
  await click('收起对话')
  console.log('PASS 桌面并排监视，手机按需展开，输入框和导航保持可用')
  await nav('设置')
  await click('添加分组')
  await page.getByLabel('分组名称').fill('研发跟进')
  await page.getByLabel('项目甲 · 全部会话').check()
  await page.getByLabel('简报频率').selectOption('weekly')
  await page.getByLabel('简报星期').selectOption('3')
  await page.getByLabel('简报时间').fill('09:12')
  await page.getByLabel('简报频率').selectOption('manual')
  await click('保存设置')
  await page.getByText('设置已保存').waitFor()
  const saved = await snapshot()
  assert.deepEqual(saved.settings.groups, [{ name: '研发跟进', members: [{ workspaceId: project }] }])
  await nav('首页')
  await click('研发跟进')
  assert.equal(await page.getByLabel('筛选工作区').inputValue(), 'group:研发跟进')
  await nav('首页')
  const calls = () => requests.filter((r) => JSON.stringify(r.system ?? '').includes('生成私人助理任务简报'))
  assert.equal(calls().length, 0)
  await click('生成简报')
  await page.locator('.gw-brief summary').waitFor({ timeout: 12000 })
  assert.equal(calls().length, 1)
  assert.doesNotMatch(JSON.stringify(calls()[0].messages), /蓝莓|湖绿色|首页原生消息/)
  assert.match(JSON.stringify(calls()[0].messages), /12 项测试通过/)
  await nav('刷新')
  await page
    .locator('.gw-compose [data-composer-placeholder]')
    .getByText('测试已完成，请核对结果。')
    .waitFor()
  assert.equal(calls().length, 1)
  assert.equal((await input.innerText()).trim(), '')
  console.log('PASS 分组保存和筛选，默认模型简报只含任务摘要，刷新不生成，灰字不入草稿')
}

export async function checkMainSync({ page, main, rpc }) {
  // Simulate a list request that predates the main session binding. The owner
  // snapshot and the workspace feed still contain the real main session.
  let omitted = false
  const omitMain = async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    const { items } = json.result.value
    omitted = items.some((s) => s.sessionId === main)
    json.result.value.items = items.filter((s) => s.sessionId !== main)
    await route.fulfill({ response, json })
  }
  await page.route('**/api/session/list', omitMain, { times: 1 })
  await page.goto(new URL('/?sync=1#gw-assistant-home', page.url()).href)
  const input = page.locator('.gw-compose [data-composer-input]')
  const alert = page.locator('.gw-home [role=alert]')
  await input.or(alert).first().waitFor()
  assert(omitted)
  assert.equal(await alert.count(), 0)
  assert.equal(
    await page.locator('.gw-compose [data-conversation-session]').getAttribute('data-conversation-session'),
    main,
  )
  console.log('PASS 首次会话列表缺少有效主会话时自动同步，未提示失效')
  await rpc('workspace/archiveSession', { sessionId: main })
  await input.waitFor({ state: 'hidden' })
  await rpc('workspace/unarchiveSession', { sessionId: main })
  await input.waitFor()
  assert.equal(await alert.count(), 0)
  console.log('PASS 归档立即停用输入框，取消归档后原地恢复')
  await page.route('**/api/session/list', omitMain)
  await page.goto(new URL('/?sync=2#gw-assistant-home', page.url()).href)
  await page.getByText('重新同步', { exact: true }).waitFor()
  assert.equal(await input.count(), 0)
  await page.unroute('**/api/session/list', omitMain)
  await page.getByText('重新同步', { exact: true }).click()
  await input.waitFor()
  console.log('PASS 持续缺项时不开放输入框，可手动同步恢复')
}
