import { isAbsolute, join, parse } from 'node:path'
import { homedir } from 'node:os'
import { lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { z } from 'zod'

export const projectsSchema = z.object({
  root: z.string().trim().min(1),
  preset: z.string().trim().min(1),
  read: z.boolean(),
})

// The project name always supplies exactly one new directory component.
export const projectName = z
  .string()
  .trim()
  .max(80)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N}\p{M} ._()-]*$/u, '项目名请用单层目录名，以字母、汉字或数字开头')

export function checkRoot(root: string) {
  if (!isAbsolute(root) || !statSync(root, { throwIfNoEntry: false })?.isDirectory())
    throw Error('项目父目录必须是已存在的绝对目录')
  const canonical = realpathSync(root)
  if (canonical === parse(canonical).root) throw Error('请选择专用项目目录')
  return canonical
}

export function makeDirectory(root: string, name: string) {
  if (checkRoot(root) !== root) throw Error('项目父目录已变化，请重新指定')
  const path = join(root, name)
  try {
    mkdirSync(path, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw Error('项目目录已存在，未接管或覆盖')
    throw error
  }
  if (!lstatSync(path).isDirectory() || realpathSync(path) !== path) throw Error('项目目录已变化，停止创建')
  return path
}

function projectTail(text: string, name: string) {
  const match = text.match(
    /^(?:请帮我|帮我|给我|请)?(?:(?:新建|创建|开设|开|建)(?:一个|个)?新?|整一?个新)项目(?:叫做|叫|名为|取名|命名为)?[\s:：]*[「“"]?([^，,:：。！？!?；;\n」”"]+)[」”"]?(.*)$/su,
  )
  if (match && match[1].trim() === name) return match[2].trim()
}

// Separate location from the task before matching the owner's project instruction.
export function projectLocation(text: string, name: string, requested?: string) {
  const prefix = text.match(
    /^(?:请帮我|帮我|给我|请)?在(.+?)[,，]?\s*((?:新建|创建|开设|开|建|整)(?:一个|个)?新?项目.*)$/su,
  )
  let command = prefix?.[2] ?? text
  const tail = projectTail(command, name) ?? ''
  const placement = /^[，,]\s*(?:放在|放到|建在|建到|存放在|(?:位置|父目录)\s*[为:：])\s*([^，,。；;\n]+)/u
  const suffix = tail.match(placement)
  if (suffix) {
    if (prefix || placement.test(tail.slice(suffix[0].length))) throw Error('请只指定一个项目父目录')
    command = command.replace(suffix[0], '')
  }
  const raw = (prefix?.[1] ?? suffix?.[1])?.trim()
  // A bare path may itself end in 里 or 下. Only strip a separated suffix.
  const location = raw
    ?.replace(/(?<=[\s」”"`])(?:目录下|下|里)$/u, '')
    .trim()
    .replace(/^[「“"`]|[」”"`]$/gu, '')
  if (requested && requested !== location)
    throw Error('项目父目录与本轮指令不符，请用「在 /路径 下新建项目名称」指定位置')
  if (!prefix && !suffix) return { command }
  if (!location) throw Error('请指定项目父目录')
  const parent = location === '~' || location.startsWith('~/') ? homedir() + location.slice(1) : location
  if (!isAbsolute(parent) || parent.split('/').includes('..') || /[\u0000-\u001f]/u.test(parent))
    throw Error('请用绝对路径或 ~/ 指定项目父目录，不要使用 ..')
  return { command, parentDir: checkRoot(parent) }
}

export const shortReply = /(?:先)?用[一二两三四五六七八九十0-9]+句话(?:回复|说明|回答)/u

export function projectBody(text: string, name: string, body: string) {
  if (!body) return body
  const task = projectTail(text, name)?.match(/^[，,：:]\s*(.+)$/su)?.[1]
  if (!task) return body
  if (text === body) return task
  // Restore only a missing format clause between two exact fragments of the same task.
  const clause = task.match(shortReply)
  if (!clause || clause.index === undefined || task.includes(body)) return body
  const before = task.slice(0, clause.index)
  const after = task.slice(clause.index + clause[0].length)
  if (!/[,，]$/.test(before) || !/^[,，]./.test(after)) return body
  const offset = before.length + after.length - 1 - body.length
  if (offset >= 0 && offset < before.length - 1 && before.slice(offset) + after.slice(1) === body)
    return task.slice(offset)
  return body
}

export function namesProject(text: string, name: string, body: string) {
  const rest = projectTail(text, name)
  if (rest === undefined) return false
  return body ? rest.includes(body) : /^[。！!]*$/.test(rest)
}
