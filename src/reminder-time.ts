// Keep timestamps numeric in storage and UI, but give the model the host's resolved calendar date.
export function reminderTimeText(at: number, dayOnly = false, weekOnly = false) {
  const date = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
  const weekday = '周' + '日一二三四五六'[date.getDay()]
  if (weekOnly) return day + ' ' + weekday + '开始的一周'
  const time = dayOnly ? '' : ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  return day + ' ' + weekday + time
}
