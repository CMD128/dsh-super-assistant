import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function regulate({
  page,
  main,
  project,
  target,
  model,
  ask,
  rpc,
  until,
  snapshot,
  workspace,
  create,
}) {
  const body = '检查文件同步状态，验证中断'
  let release
  model.hold = new Promise((resolve) => {
    release = resolve
  })
  try {
    model.commands.unshift({
      marker: '请监管同步',
      tool: 'assistant_draft',
      args: { kind: 'task', workspaceId: project, sessionId: target, body },
    })
    await page.goto(new URL('/?control#gw-assistant', page.url()).href)
    const trigger = page.locator('.gw-monitor-trigger')
    await trigger.waitFor()
    await ask(main, '请监管同步')
    await until(async () => (await rpc('session/state', { sessionId: target })).running, '目标启动')
    // A is the only delegation. B was started directly by the user in another project.
    const manualProject = await workspace('手动项目')
    const manual = await create(manualProject, 'standard')
    const { settings, revision } = await snapshot()
    await rpc('gwAssistant/save', {
      revision,
      settings: {
        ...settings,
        workspaces: [...settings.workspaces, { id: manualProject, read: true, deliver: true }],
      },
    })
    const running = async (sessionId) => (await rpc('session/state', { sessionId })).running
    await ask(manual, '整理日报布局，等候核对')
    await until(
      async () =>
        (await rpc('gwAssistant/overview', { workspaceId: manualProject, offset: 0 })).sessions[0]?.status
          ?.live?.ref,
      '用户目标运行',
    )
    const finish = async () => until(async () => !(await running(main)), '助理查询结束')
    await finish()
    model.commands.unshift({ marker: '同时查两个项目', tool: 'assistant_project_overview', args: {} })
    await ask(main, '同时查两个项目')
    await finish()
    await ask(main, '暂停一下吧')
    await finish()
    assert(await running(target))
    assert(await running(manual))
    console.log('PASS 两个项目同时运行，查完概览后未指定暂停对象，两边继续')
    model.commands.unshift({
      marker: '单查手动项目',
      tool: 'assistant_project_overview',
      args: { workspaceId: manualProject },
    })
    await ask(main, '单查手动项目')
    await finish()
    await ask(main, '暂停一下吧')
    await until(async () => !(await running(manual)), '短句中断刚查询的目标')
    assert(await running(target))
    await finish()
    console.log('PASS 另一个项目由用户手动发起，单查它再暂停，只中断它，原交办继续运行')
    await ask(manual, '整理日报布局，第二次等候核对')
    await until(async () => await running(manual), '另一个手动会话继续')
    const stop = '帮我把手动项目那边还在跑的会话强制停了'
    model.commands.unshift({
      marker: stop,
      tool: 'assistant_session_status',
      args: { sessionId: manual },
      then: { tool: 'assistant_session_control', args: { sessionId: manual, action: 'stop' } },
    })
    await ask(main, stop)
    await until(async () => !(await running(manual)), '同轮查状态再自然语言停止')
    await finish()
    assert(await running(target))
    console.log('PASS 控制工具停止指定手动会话，其他项目继续')
    await trigger.click()
    const card = page.locator('.gw-monitor:visible article').filter({ hasText: body })
    await card.getByText('停止本轮', { exact: true }).waitFor()
    await page.mouse.move(2, 2)
    await page.screenshot({ path: 'artifacts/停止本轮.png' })
    await card.getByText('停止本轮', { exact: true }).click()
    await until(async () => !(await rpc('session/state', { sessionId: target })).running, '停止生效')
    const task = await until(
      async () =>
        (await snapshot()).tasks.find((t) => t.title === body && t.receipt && t.status === 'cancelled'),
      '中断任务已记录',
    )
    const receipt = page.locator('.gw-result[data-result="' + task.id + '/' + task.receipt + '"]')
    await receipt.getByText(/已中断/).waitFor()
    await delay(400)
    assert.equal(task.status, 'cancelled')
    assert(task.receipt)
    await assert.rejects(
      rpc('gwAssistant/control', {
        ref: { sessionId: target, start: 0, inputId: task.messageId },
        action: 'stop',
      }),
      /变化|结束/,
    )
    await page.screenshot({ path: 'artifacts/中断回执.png' })
    await page.setViewportSize({ width: 360, height: 800 })
    await page.locator('.gw-monitor:visible').waitFor({ state: 'hidden' })
    await delay(300)
    assert(await receipt.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await page.screenshot({ path: 'artifacts/中断回执-360.png' })
    await page.setViewportSize({ width: 1200, height: 820 })
    await receipt.getByText('已读', { exact: true }).click()
    await until(
      async () => (await snapshot()).tasks.find((t) => t.id === task.id).seen === task.receipt,
      '回执同步已读',
    )
    console.log('PASS 原生会话停止交办，收到中断回执，旧按钮失效，已读同步')
    await until(async () => !(await rpc('session/state', { sessionId: main })).running, '主会话空闲')
    await ask(main, '请监管同步')
    await until(async () => (await rpc('session/state', { sessionId: target })).running, '第二轮启动')
    await until(async () => !(await rpc('session/state', { sessionId: main })).running, '主会话就绪')
    await ask(main, '暂停一下吧')
    await until(async () => !(await rpc('session/state', { sessionId: target })).running, '自然语言暂停')
    await until(
      async () =>
        (await snapshot()).tasks.filter((t) => t.title === body && t.status === 'cancelled').length === 2,
      '中断计数',
    )
    console.log('PASS 助理收到「暂停一下吧」后直接中断唯一在途任务')
    await until(async () => !(await rpc('session/state', { sessionId: main })).running, '再次空闲')
    await ask(main, '请监管同步')
    await until(async () => (await rpc('session/state', { sessionId: target })).running, '第三轮启动')
    await until(async () => !(await rpc('session/state', { sessionId: main })).running, '等待停止后总结指令')
    await ask(main, '停下后让它总结一下')
    await until(
      async () =>
        (await snapshot()).tasks.some((t) => t.title.startsWith('停止后总结') && t.status === 'review'),
      '停止后总结',
    )
    console.log('PASS 停止并总结不中途改派，另起一轮返回文字结论')
    const summaryTask = (await snapshot()).tasks.find((t) => t.title.startsWith('停止后总结'))
    await rpc('gwAssistant/closeReview', { taskId: summaryTask.id, receipt: summaryTask.receipt })
    await until(async () => !(await rpc('session/state', { sessionId: main })).running, '等待汇报测试')
    await ask(main, '请监管同步')
    await until(async () => (await rpc('session/state', { sessionId: target })).running, '第四轮启动')
    if (!(await page.locator('.gw-monitor:visible').count())) await trigger.click()
    await card.getByText('让它先汇报', { exact: true }).waitFor()
    await card.getByText('让它先汇报', { exact: true }).click()
    await until(
      async () =>
        (await rpc('session/state', { sessionId: target })).queue.some(
          (m) => m.placement === 'context' && JSON.stringify(m.content).includes('汇报已有结果'),
        ),
      '同轮插话入队',
    )
    console.log('PASS 要求汇报以转交来源送进下一步队列')
    const reopen = new URL('/?receipts#gw-assistant', page.url()).href
    await page.goto('about:blank')
    release()
    await delay(1400)
    await page.goto(reopen)
    await until(async () => !(await rpc('session/state', { sessionId: target })).running, '插话执行')
    await page
      .locator('.gw-result[data-unread=true]:visible')
      .filter({ hasText: body })
      .getByText(/待核对/)
      .last()
      .waitFor()
    const latest = (await snapshot()).tasks.find((t) => t.title === body)
    assert.equal(latest.status, 'review')
    assert(latest.receipt)
    console.log('PASS 离开页面后执行者结束，重开原助理显示待核对回执')
  } finally {
    release()
    model.hold = undefined
  }
}
