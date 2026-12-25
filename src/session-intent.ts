// The DSH composer serializes each line of a selected quote with a Markdown prefix.
export function sessionInstruction(text: string) {
  return text.replace(/^[ \t]*>[^\r\n]*/gm, '').trim()
}

export function sessionCapabilityQuery(text: string) {
  const direct = sessionInstruction(text)
  return (
    /^[ \t]*>.*(?:归档|assistant_sessions)/m.test(text) &&
    /工具|支持|权限|能力|能否|能不能|assistant_sessions/.test(text) &&
    /^(?:现在|目前)(?:呢|有了吗|可以了吗|能归档了吗|能用了吗)[?？。！!]*$/.test(direct)
  )
}

export function sessionPreview(text: string) {
  const s = sessionInstruction(text).replace(/(哪些(?:可以|能)(?:取消归档|归档))[?？]$/, '$1')
  if (!/^(?:请)?(?:预览|先列(?:出|一下).*拟)/.test(s) || !s.includes('会话')) return
  if (/不|别|已归档|未归档|恢复|还原|清理|清空|删除|移除|转述|告诉|任务|卡片|[?？]|假设|如果/.test(s)) return
  const verbs = s.match(/取消归档|解除归档|反归档|归档/g)
  if (!verbs) return
  if (verbs.every((v) => v === '归档')) return 'archive'
  if (verbs.every((v) => v !== '归档')) return 'restore'
}

export function confirmsSessionPlan(text: string) {
  return /^(?:请)?(?:执行吧|就这些|按刚才说的办|按预览执行)[。！!]*$/.test(text.trim())
}

export function sessionIntent(text: string, action: 'archive' | 'restore' | 'remove') {
  const direct = sessionInstruction(text)
  const instruction = direct.replace(/「[^」]*」|“[^”]*”|"[^"]*"/g, '')
  if (
    /预览|列出|列一下|多少|可归档|拟归档|归档前|归档后|归档的影响|归档有什么|归档会怎样|支持归档|能归档|哪些|哪(?:个|些|部分)|看看|看一下|查询|检查一下|统计|什么|条件|建议|转述|发消息|消息内容|原文|恢复.*(?:工作$|运行|执行|任务)|[？?]|吗|能否|是否|可否|能不能|可不可以|怎么|如何|如果|假如|假设|比如|示例|起草|转发|转告|告诉|交办|发给|让它|让他|不执行|先确认|只读|[只仅](?:查|看|问|讨论|核对)|归档(?:任务|卡片|看板|项目文件)/.test(
      direct,
    )
  )
    return false
  const verb = {
    archive: /归档/,
    restore: /取消归档|解除归档|反归档|恢复.*(?:归档|会话)|还原.*会话/,
    remove: /清空|清除|清掉|清理|移除|删除|删掉/,
  }[action]
  if (action === 'archive' && !/会话|归档(?:它|这|那|刚才|全部|所有|吧|$|[。！!，,])/.test(instruction))
    return false
  if (action === 'archive' && /任务|看板|卡片/.test(instruction) && !instruction.includes('会话'))
    return false

  const clauses = instruction.split(/[，,。；;\n]/).filter((c) => verb.test(c))
  return (
    clauses.length > 0 &&
    clauses.every(
      (c) =>
        (action !== 'remove' || (/队列|排队|指令|待发|积压/.test(c) && !c.includes('保留'))) &&
        !/(?:没(?:有)?(?:让|说|要求|叫|请|授权|同意|要|打算|想)|不要|不必|不用|暂不|先不|不准|不允许|不需要|禁止|不再|别|不(?!活跃))/.test(c) &&
        (action !== 'archive' || !/取消归档|解除归档|反归档|恢复|还原|未归档|已归档|归档状态/.test(c)),
    )
  )
}
