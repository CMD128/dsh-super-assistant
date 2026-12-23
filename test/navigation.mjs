import assert from 'node:assert/strict'
export async function navigation({ page, main, rpc, snapshot }) {
  const original = await snapshot()
  const inline = (task) => page.locator('.gw-result[data-result="' + task.id + '/' + task.receipt + '"]')
  const review = original.tasks.find(
    (t) => t.title === '检查文件同步状态，验证中断' && t.callerId === main && t.status === 'review',
  )
  assert(review)
  const receipt = inline(review)
  await rpc('session/rename', { sessionId: main, title: '无绑定回执检查' })
  await rpc('gwAssistant/save', { revision: original.revision, settings: { ...original.settings, main: '' } })
  await page.goto(new URL('/?unbound', page.url()).href)
  await page.getByText('无绑定回执检查', { exact: true }).first().click()
  await page
    .locator('[data-conversation-variant=main][data-conversation-session="' + main + '"]:visible')
    .waitFor()
  await receipt.getByText(/待核对/).waitFor()
  await page.setViewportSize({ width: 360, height: 800 })
  await receipt.getByText(/待核对/).waitFor()
  await page.locator('.gw-monitor:visible').waitFor({ state: 'hidden' })
  await page.waitForTimeout(350) // Let the native sidebar finish its slide after the viewport change.
  await receipt.getByText(/待核对/).click({ trial: true })
  assert(
    await receipt.evaluate(
      (el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth,
    ),
  )
  await page.screenshot({ path: 'artifacts/未绑定主会话-360.png' })
  await page.setViewportSize({ width: 1200, height: 820 })
  console.log('PASS 未绑定主会话时，原发起助理重开仍有自己的回执')

  const cancelled = original.tasks.find(
    (t) =>
      t.title === '检查文件同步状态，验证中断' &&
      t.status === 'cancelled' &&
      t.receipt !== t.seen &&
      t.callerId === main,
  )
  assert(cancelled)
  await rpc('gwAssistant/setHidden', { taskId: cancelled.id, hidden: false })
  await rpc('gwAssistant/save', { revision: (await snapshot()).revision, settings: original.settings })
  await page.goto(new URL('/?restored#gw-assistant', page.url()).href)
  await receipt.getByText(/待核对/).waitFor()
  await receipt.getByText('已读', { exact: true }).click()
  const stopped = inline(cancelled)
  await stopped.getByText(/已中断/).click()
  await page.locator('.gw-task .gw-body:visible').waitFor()
  assert.match(await page.locator('.gw-switch .gw-on').innerText(), /当前/)
  console.log('PASS 从中断回执进入已恢复的任务，打开当前列表及对应详情')

  const jump = (hash) =>
    page.evaluate((hash) => {
      location.hash = hash
    }, hash)
  await jump('gw-assistant-home')
  await page.locator('.gw-compose [data-composer-input]:visible').waitFor()
  await jump('gw-assistant')
  await page
    .locator('[data-conversation-variant=main][data-conversation-session="' + main + '"]:visible')
    .waitFor()
  assert.equal(new URL(page.url()).hash, '')
  console.log('PASS 面板已打开时，同页旧书签与直达主会话分别生效')

  // Supply an observable repetition warning without running a looping shell command.
  const warning = {
    ...cancelled,
    title: '检查文件同步状态',
    summary: '已连续 6 次返回相同结果',
    detail: '已连续 6 次返回相同结果',
    status: 'running',
    canHide: false,
    live: { alert: true, activity: '疑似重复' },
    hideAt: undefined,
  }
  const stub = async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    json.result.value.tasks = [
      warning,
      ...['failed', 'partial', 'review'].map((status) => ({
        ...cancelled,
        id: status,
        title: '历史记录 ' + status,
        status,
        hideAt: undefined,
        answered: status === 'review',
        canHide: status !== 'review',
      })),
    ]
    await route.fulfill({ response, json })
  }
  await page.route('**/api/gwAssistant/snapshot', stub)
  await page.route('**/api/gwAssistant/monitor', stub)
  await page.goto(new URL('/?warning#gw-assistant', page.url()).href)
  await page.locator('.gw-monitor-trigger').filter({ hasText: '1 待处理' }).waitFor()
  await page.getByText('私人助理', { exact: true }).first().click()
  const cards = page.locator('.gw-glance').filter({ hasText: warning.title })
  await cards.first().waitFor()
  assert.equal(await cards.count(), 1)
  await page.locator('.gw-nav').getByText('任务', { exact: true }).click()
  const lane = page.locator('.gw-lane').filter({ hasText: warning.title })
  await lane.first().waitFor()
  assert.match(await lane.locator('h4').innerText(), /需要你处理/)
  const ended = page.locator('.gw-lane').filter({ hasText: '历史记录 partial' })
  assert.match(await ended.locator('h4').innerText(), /已结束/)
  assert.equal(await ended.locator('.gw-task').count(), 3)
  console.log('PASS 普通失败、部分完成及已有答复不占待处理数，仍可从已结束查看')
  await page.screenshot({ path: 'artifacts/重复提醒-看板.png' })
  // Last page with intercepted refreshes. Let intercepted refreshes finish before stopping DSH.
  await page.unrouteAll({ behavior: 'wait' })
  await page.close()
  console.log('PASS 同一运行告警在首页只出现一次，顶栏和看板同列待处理')
}
