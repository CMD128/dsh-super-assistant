import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function receipts({ restart, workspace, create, ask, rpc, snapshot, model, requests, until }) {
  let page = await restart()
  const main = await create(await workspace('助理回传测试'), 'gw-assistant')
  const project = await workspace('同步项目')
  const target = await create(project, 'standard')
  async function initialize(id, title) {
    await ask(id, title)
    await until(async () => !(await rpc('session/state', { sessionId: id })).running, title)
    await rpc('session/rename', { sessionId: id, title })
  }
  await initialize(main, '主助理')
  await initialize(target, '文件比对')
  const settings = {
    main,
    mode: 'unrestricted',
    sources: [],
    workspaces: [{ id: project, deliver: true, read: true }],
  }
  await rpc('gwAssistant/save', { settings, revision: (await snapshot()).revision })
  const flow = '[data-conversation-variant=main][data-conversation-session="' + main + '"]:visible'
  async function visit(path) {
    await page.goto(new URL('/?' + path + '#gw-assistant', page.url()).href)
    await page.locator(flow).waitFor()
  }
  await page.setViewportSize({ width: 1720, height: 940 })
  await visit('receipt')
  model.commands.unshift({
    marker: '请核对本次同步',
    tool: 'assistant_draft',
    args: { kind: 'task', workspaceId: project, sessionId: target, body: '检查文件同步状态' },
  })
  await ask(main, '请核对本次同步')
  const receipt = page.locator('.gw-receipt .gw-strip:visible')
  await receipt.getByText(/待核对/).waitFor({ timeout: 8000 })
  const task = (await snapshot()).tasks.find((t) => t.callerId === main)
  const result = () => page.locator(flow + ' .gw-result:visible')
  await result()
    .getByText(/两份文件需要确认/)
    .waitFor()
  const modelCalls = requests.length
  const align = async () => {
    await delay(400)
    const box = await receipt.boundingBox()
    const card = await page.locator(flow + ' [data-composer-card]:visible').boundingBox()
    assert(
      Math.abs(box.x - card.x) < 1 && Math.abs(box.width - card.width) < 1,
      JSON.stringify({ box, card }),
    )
  }
  await align()
  await page.screenshot({ path: 'artifacts/回传-桌面.png' })
  await page.locator('.gw-monitor-trigger').click()
  await page.locator('.gw-monitor:visible').waitFor()
  await align()
  for (const width of [412, 360]) {
    await page.setViewportSize({ width, height: 800 })
    await page.locator('.gw-monitor:visible').waitFor({ state: 'hidden' })
    await align()
  }
  await page.screenshot({ path: 'artifacts/回传-360.png' })
  console.log('PASS 1720 桌面及展开监视栏、412/360 手机回执条与输入卡左右边缘对齐')
  // Separate browser contexts share only the temporary DSH login, not in-page notifications.
  const peer = await page
    .context()
    .browser()
    .newPage({ storageState: await page.context().storageState() })
  peer.setDefaultTimeout(6000)
  await peer.route('**/*', (r) =>
    new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort(),
  )
  await peer.goto(new URL('/?peer#gw-assistant', page.url()).href)
  await peer
    .locator('.gw-receipt:visible')
    .getByText(/待核对/)
    .click()
  const tile = peer.locator('.gw-task:visible').filter({ hasText: '检查文件同步状态' })
  await tile.waitFor()
  await receipt.getByText('已读', { exact: true }).click()
  await receipt.waitFor({ state: 'hidden' })
  await page.locator('.gw-monitor-trigger').filter({ hasText: '空闲' }).waitFor()
  const monitor = () => rpc('gwAssistant/monitor', { callerId: main })
  assert.equal((await monitor()).tasks.length, 0)
  assert.equal((await monitor()).reports.length, 0)
  const row = (await snapshot()).tasks.find((t) => t.id === task.id)
  assert.equal(row.status, 'closed')
  assert.equal(row.hideAt, 0)
  assert.match(await result().innerText(), /两份文件需要确认/)
  await page.screenshot({ path: 'artifacts/回传-已读.png' })
  await peer.locator('.gw-switch .gw-on').filter({ hasText: '当前 0' }).waitFor()
  assert.equal(await tile.count(), 0)
  await peer.getByText('已隐藏 1', { exact: true }).click()
  await tile.getByText('恢复', { exact: true }).click()
  await page.locator('.gw-monitor-trigger').click()
  const monitorCard = page.locator('.gw-monitor:visible article').filter({ hasText: '检查文件同步状态' })
  await monitorCard.waitFor()
  await peer.locator('.gw-switch').getByText('当前 1', { exact: true }).click()
  await tile.getByText('隐藏', { exact: true }).click()
  await monitorCard.waitFor({ state: 'hidden' })
  await page.locator('.gw-monitor:visible').getByText('关闭', { exact: true }).first().click()
  await peer.close()
  console.log('PASS 独立双端同步已读、恢复和再次隐藏，未手动刷新')

  await result().getByText('查看任务').click()
  await page.locator('.gw-task .gw-body:visible').filter({ hasText: '两份文件需要确认' }).waitFor()
  console.log('PASS 已读从当前看板、未读条和待办计数同步消失，原生聊天仍有正文，可定位隐藏卡片')
  await visit('reload')
  await result().waitFor()
  page = await restart()
  await visit('restart')
  await result().waitFor()
  assert.equal(await result().count(), 1)
  assert.equal(requests.length, modelCalls)
  const { cursor } = await rpc('session/state', { sessionId: main })
  const { records } = await rpc('session/events', {
    address: { kind: 'session', sessionId: main },
    throughSeq: cursor,
  })
  const events = records.map((r) => r.event).filter((e) => e.type === 'plugin:gw-assistant/result')
  assert.equal(events.length, 1)
  assert.equal(events[0].ignorable, true)
  assert.deepEqual(events[0].data, { taskId: task.id, receipt: task.receipt })
  console.log('PASS 刷新、重启后仅一条交办结果，DSH 只存任务与回执编号，未触发新模型请求')
  await rpc('gwAssistant/save', {
    settings: { ...settings, workspaces: [] },
    revision: (await snapshot()).revision,
  })
  assert.deepEqual((await monitor()).messages, {})
  await result().waitFor({ state: 'hidden' })
  assert(!(await page.locator(flow).innerText()).includes('两份文件需要确认'))
  console.log('PASS 撤销授权后，停留在原生聊天的窗口自动移除旧结果')
  await visit('revoked')
  await page.locator('.gw-monitor-trigger').filter({ hasText: '空闲' }).waitFor()
  assert.equal(await result().count(), 0)
  assert(!(await page.locator(flow).innerText()).includes('两份文件需要确认'))
  console.log('PASS 撤销项目授权后不再解析聊天中的交办结果')
}
