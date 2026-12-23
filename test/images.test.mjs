import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile, mkdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ownerImages } from '../src/images.ts'

test('上传目录与原生图片混排时保持原始图序，不接受链接、任意路径或超限图片', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'assistant-image-'))
  t.after(() => rm(cwd, { recursive: true }))
  const dir = join(cwd, '.dsh-file-attachment')
  await mkdir(dir)
  const path = join(dir, '第一张.png')
  await writeFile(path, 'pixels')
  const agent = { session: { header: { cwd } }, model: { current: () => ({ model: 'vision' }) } }
  const ctx = {
    llm: { resolveModelInfo: async () => ({ inputModalities: ['image'] }) },
    attachments: {
      imageLimits: { maxImagesPerMessage: 2, maxImageBytes: 9, maxMessageImageBytes: 10 },
      saveImages: async (items) => items.map((item) => ({ attachmentId: item.name })),
    },
  }
  const read = (text) =>
    ownerImages(
      {
        content: [
          { type: 'text', text },
          { type: 'image', attachment: { attachmentId: 'native', bytes: 3 } },
        ],
      },
      agent,
      ctx,
    )
  const ids = async (text) => (await read(text)).images.map((i) => i.attachmentId)
  assert.deepEqual(await ids('@' + path + ' 看图'), ['第一张.png', 'native'])
  assert.deepEqual(await ids('@' + join(cwd, 'other.png')), ['native'])
  await symlink(path, join(dir, 'link.png'))
  await assert.rejects(read('@' + join(dir, 'link.png')))
  await writeFile(path, 'too large')
  await assert.rejects(read('@' + path), /限制/)
})
