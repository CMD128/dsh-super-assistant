import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { AttachmentStore, ImageAttachmentRef, ImageMediaType } from '@deepseek-ai/dsh-attachment'
import type { ImageBlock } from '@deepseek-ai/dsh-llm'

export type ImageRef = ImageAttachmentRef
export async function requireVision(llm: any, agent: any) {
  const selection = agent.model.current()
  const route = selection && (await llm.resolveModelInfo(selection.provider, selection.model))
  if (!route?.inputModalities?.includes('image')) throw Error('会话模型未声明支持图片，请切换到视觉模型。')
}

export const imageBlocks = (images: readonly ImageRef[] = []): ImageBlock[] =>
  images.map((attachment) => ({ type: 'image', attachment }))

const formats = new Map<string, ImageMediaType>([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
])

// dsh-file-attachment encodes uploads as @absolute-path, quoting spaces.
// Accept only direct children of this session's own upload directory.
export async function ownerImages(
  input: { content: ({ type: 'text'; text: string } | ImageBlock | { type: 'file' })[] },
  agent: any,
  ctx: { attachments: AttachmentStore; llm: any },
) {
  const native = input.content.filter((part): part is ImageBlock => part.type === 'image')
  const files: { path: string; mediaType: ImageMediaType }[] = []
  const parts: ((typeof input.content)[number] | { type: 'upload'; index: number })[] = []
  for (const part of input.content) {
    if (part.type !== 'text') {
      parts.push(part)
      continue
    }
    let start = 0
    for (const match of part.text.matchAll(/@(?:"([^"\n]+)"|([^\s"]+))/gu)) {
      const path = match[1] ?? match[2]
      const mediaType = formats.get(extname(path).toLowerCase())
      if (!mediaType || !path.includes('.dsh-file-attachment')) continue
      if (dirname(path) !== join(agent.session.header.cwd, '.dsh-file-attachment')) continue
      const text = part.text.slice(start, match.index)
      if (text.trim()) parts.push({ type: 'text', text })
      parts.push({ type: 'upload', index: files.length })
      files.push({ path, mediaType })
      start = match.index + match[0].length
    }
    const text = part.text.slice(start)
    if (text.trim()) parts.push({ type: 'text', text })
  }
  const images = native.map((part) => part.attachment)
  if (!files.length) return { images, content: input.content }
  await requireVision(ctx.llm, agent)
  const { attachments } = ctx
  const limits = attachments.imageLimits
  if (files.length + native.length > limits.maxImagesPerMessage) throw Error('图片数量超过 DSH 限制')
  const dir = await lstat(dirname(files[0].path))
  if (!dir.isDirectory()) throw Error('附件目录不可用')
  let remaining = limits.maxMessageImageBytes - images.reduce((sum, i) => sum + i.bytes, 0)
  const inputs = []
  for (const { path, mediaType } of files) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.size > Math.min(remaining, limits.maxImageBytes))
        throw Error('图片无效或超过 DSH 限制')
      remaining -= stat.size
      inputs.push({ data: await file.readFile(), mediaType, name: basename(path) })
    } finally {
      await file.close()
    }
  }
  const saved = await attachments.saveImages(inputs)
  const blocks = imageBlocks(saved)
  const content = parts.map((part) => (part.type === 'upload' ? blocks[part.index] : part))
  return { content, images: content.flatMap((p) => (p.type === 'image' ? [p.attachment] : [])) }
}

export function selectImages(images: ImageRef[] | undefined, numbers?: string) {
  if (numbers === 'none') return undefined
  if (!numbers) return images?.length ? images : undefined
  const selected = numbers.split(/[,，]/).map((n) => n.trim())
  if (selected.some((n) => !/^[1-9]\d*$/.test(n) || !images?.[Number(n) - 1]))
    throw Error('只能选择本条用户消息中的图片序号')
  return [...new Set(selected)].map((n) => images![Number(n) - 1])
}
