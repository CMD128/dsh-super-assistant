// Only a bounded description leaves the host. Match complete, consecutive, serial calls.
export function observe(events: any[]) {
  let parallel = false,
    partial = false,
    active: any,
    last = '',
    count = 0,
    first = 0,
    elapsed = 0,
    lastName = '',
    resultAt = 0
  const reset = () => {
    count = 0
    last = ''
    active = undefined
  }
  for (const { type, data, time } of events) {
    if (
      (type === 'user/message' && data.source?.kind !== 'time-context') ||
      (type === 'assistant/message' &&
        data.message.content.some((p: any) => p.type === 'text' && p.text.trim()))
    ) {
      reset()
      lastName = ''
    }
    if (type === 'tool/call') {
      lastName = data.name
      resultAt = 0
      if (active) parallel = true
      if (active || data.name !== 'bash') reset()
      active = { ...data, time }
    }
    if (type !== 'tool/result') continue
    const m = data.message
    if (!active || m.toolCallId !== active.callId || active.turn !== data.turn || active.step !== data.step) {
      reset()
      continue
    }
    resultAt = time
    const args = active.arguments
    active = undefined
    if (lastName !== 'bash' || m.content.some((p: any) => p.type !== 'text')) {
      reset()
      continue
    }
    let parsed
    try {
      parsed = typeof args === 'string' ? JSON.parse(args) : args
    } catch {
      reset()
      continue
    }
    if (typeof parsed?.command !== 'string') {
      reset()
      continue
    }
    const { description, ...params } = parsed
    const key = JSON.stringify([params, m.isError, m.content.map((p: any) => p.text)])
    if (last !== key) {
      count = 0
      first = time
      last = key
      partial = /truncated|omitted|截断|已省略/i.test(key)
    }
    count++
    elapsed = Math.floor((time - first) / 1000)
  }
  const tool = lastName === 'bash' ? 'Bash' : '工具'
  const alert = count >= 6 && elapsed >= 30
  const activity =
    count > 1
      ? (alert ? '疑似重复 · ' : '') + tool + ' 连续 ' + count + ' 次操作和结果相同，持续 ' + elapsed + ' 秒'
      : active
        ? tool + ' 等待返回 · ' + Math.max(0, Math.floor((Date.now() - active.time) / 1000)) + ' 秒'
        : lastName && resultAt
          ? tool + ' 已返回，尚无文字进展'
          : undefined
  return {
    activity,
    alert,
    threshold: !active && !parallel && !partial && count >= 12 && elapsed >= 60,
    repeatStart: count ? first : undefined,
  }
}
