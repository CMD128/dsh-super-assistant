import { z } from 'zod'
import { createHash, randomUUID } from 'node:crypto'
import {
  constants,
  lstatSync,
  realpathSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Source = { id: string; path: string; writable: boolean }
export const member = z.object({ workspaceId: z.string().min(1), sessionId: z.string().min(1).optional() })
export const category = z.enum(['project', 'fact', 'inference'])
const origin = { at: z.number().int().nonnegative(), callerId: z.string().min(1) }
export const entrySchema = z.discriminatedUnion('category', [
  z.object({ ...origin, category: z.literal('project'), members: z.array(member).min(1) }),
  z.object({ ...origin, category: z.enum(['fact', 'inference']) }),
])
export type Entry = z.infer<typeof entrySchema>
export type Note = { id: string; source: string; title: string; text: string; path: string; entry?: Entry }
export type RecordNote = Note & { entry: Entry }
export const recordDir = join('gw-assistant', '.records')

function checked(source: Source, path = '') {
  if (!isAbsolute(source.path)) throw new Error('资料集需要绝对路径')
  const target = resolve(source.path, path)
  if (isAbsolute(path) || path.split(sep).includes('..') || realpathSync(target) !== target) {
    throw new Error('拒绝访问越界路径或符号链接')
  }
  return target
}

function key(source: Source, path: string) {
  return createHash('sha256').update(JSON.stringify([source.id, source.path, path])).digest('base64url')
}

function stampOf(source: Source, path: string) {
  const stat = lstatSync(join(source.path, path))
  return [stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('-')
}

function managed(path: string) {
  const ownName = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.md$/
  if (dirname(path) !== 'gw-assistant' || !ownName.test(basename(path))) {
    throw new Error('映射笔记只读，不能修改或删除')
  }
  return path
}

function load(source: Source, path: string): Note {
  const target = checked(source, path)
  const stat = lstatSync(target)
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('只能读取未链接的普通文件')
  const raw = readFileSync(target, { encoding: 'utf8', flag: constants.O_RDONLY | constants.O_NOFOLLOW }).trim()
  const heading = /^#\s+([^\n]+)/.exec(raw)
  const title = heading ? heading[1].trim() : basename(path, '.md')
  const text = heading ? raw.slice(heading[0].length).trim() : raw
  return { id: key(source, path), source: source.id, path, title, text }
}

function* paths(source: Source, parent = ''): Generator<string> {
  for (const item of readdirSync(checked(source, parent), { withFileTypes: true })) {
    if (item.name.startsWith('.')) continue
    const path = join(parent, item.name)
    if (item.isDirectory()) yield* paths(source, path)
    else if (item.isFile() && /\.md$/i.test(path)) yield path
  }
}

// SQLite's default tokenizer treats a Chinese sentence as one word. Give each Han
// character a position, so queries can match phrases within that sentence.
function tokenize(text: string) {
  return text.replace(/\p{Script=Han}/gu, ' $& ')
}

function keywords(query: string): string[] {
  const parts = query.toLowerCase().replace(/\p{Script=Han}+/gu, ' $& ').match(/[\p{L}\p{N}]+/gu) ?? []
  return Array.from(new Set(parts.flatMap(part =>
    /^\p{Script=Han}{5,}$/u.test(part) ? Array.from(part.matchAll(/(?=(\p{Script=Han}{2}))/gu), match => match[1]) : [part]
  ))).slice(0, 32)
}

function excerpt(text: string, terms: string[]) {
  if (text.length <= 320) return text
  const body = text.toLowerCase()
  const first = terms.map(term => body.indexOf(term)).find(index => index >= 0) ?? 0
  const start = Math.max(0, first - 100)
  return (start > 0 ? '…' : '') + text.slice(start, start + 320) + (text.length > start + 320 ? '…' : '')
}

function persist(source: Source, path: string, title: string, body: string) {
  if (!title.trim() || /[\r\n]/.test(title)) throw new Error('标题须为一行非空文字')
  if (!body.trim()) throw new Error('正文不能为空')
  const parent = checked(source, dirname(path))
  const temp = join(parent, '.' + randomUUID() + '.tmp')
  try {
    writeFileSync(temp, '# ' + title + '\n\n' + body + '\n', { mode: 0o600, flag: 'wx' })
    renameSync(temp, join(source.path, path))
  } finally {
    rmSync(temp, { force: true })
  }
}

// Scoped files stay outside the general Markdown index, even with an older plugin.
function record(source: Source, path: string): RecordNote {
  const note = load(source, path)
  const header = /^<!-- dsh-assistant (.+) -->\r?\n/.exec(note.text)
  if (!header) throw Error('交接或画像记录缺少来源信息')
  const entry = entrySchema.parse(JSON.parse(header[1]))
  return { ...note, id: 'record:' + note.id, entry, text: note.text.slice(header[0].length).trim() }
}

export function records(sources: Source[]): RecordNote[] {
  const out: RecordNote[] = []
  for (const source of sources) {
    if (!lstatSync(join(source.path, recordDir), { throwIfNoEntry: false })) continue
    for (const name of readdirSync(checked(source, recordDir))) {
      if (!name.endsWith('.md')) continue
      managed(join('gw-assistant', name))
      out.push(record(source, join(recordDir, name)))
    }
  }
  return out.sort((a, b) => b.entry.at - a.entry.at)
}

export function writeRecord(source: Source, title: string, body: string, entry: Entry, previous?: Note) {
  if (!source.writable) throw Error('资料集只读或无权访问')
  if (!body.trim()) throw Error('正文不能为空')
  const own = join(checked(source), 'gw-assistant')
  mkdirSync(own, { recursive: true, mode: 0o700 })
  mkdirSync(join(checked(source, 'gw-assistant'), '.records'), { recursive: true, mode: 0o700 })
  const path = previous?.path ?? join(recordDir, randomUUID() + '.md')
  if (dirname(path) !== recordDir) throw Error('先前笔记类型不符')
  persist(
    source,
    path,
    title,
    '<!-- dsh-assistant ' + JSON.stringify(entrySchema.parse(entry)) + ' -->\n\n' + body,
  )
  return record(source, path)
}

export function forgetRecord(source: Source, note: RecordNote) {
  if (!source.writable || dirname(note.path) !== recordDir || record(source, note.path).id !== note.id)
    throw Error('此记录不可删除')
  unlinkSync(checked(source, note.path))
}

export function matchRecords(notes: RecordNote[], query: string) {
  const terms = keywords(query)
  return notes
    .filter((n) => !query.trim() || terms.some((t) => (n.title + ' ' + n.text).toLowerCase().includes(t)))
    .map((n) => ({ ...n, text: excerpt(n.text, terms) }))
}

export class Memory {
  private db: DatabaseSync

  constructor(indexPath: string) {
    this.db = new DatabaseSync(indexPath)
    this.db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS notes USING fts5(id UNINDEXED, path UNINDEXED, title, body, stamp UNINDEXED)')
  }

  private index(note: Note, stamp: string) {
    this.db.prepare('INSERT INTO notes VALUES (?, ?, ?, ?, ?)').run(note.id, note.path, tokenize(note.title), tokenize(note.text), stamp)
  }

  search(sources: Source[], query: string, limit = 5): Note[] {
    // The caller supplies the entire current scope. Evict revoked and deleted files.
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const stale = new Map(this.db.prepare('SELECT rowid, id, stamp FROM notes').all().map(row => [row.id, row]))
      const remove = this.db.prepare('DELETE FROM notes WHERE rowid = ?')
      for (const source of sources) {
        for (const path of paths(source)) {
          const id = key(source, path)
          const stamp = stampOf(source, path)
          const old = stale.get(id)
          if (old?.stamp !== stamp) {
            if (old) remove.run(old.rowid)
            this.index(load(source, path), stamp)
          }
          stale.delete(id)
        }
      }
      for (const old of stale.values()) remove.run(old.rowid)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    const terms = keywords(query)
    if (query.trim() && !terms.length) return []
    const hits = terms.length
      ? this.db.prepare('SELECT id FROM notes WHERE notes MATCH ? ORDER BY bm25(notes, 0,0,3,1) LIMIT ?')
        .all(terms.map(term => '"' + tokenize(term) + '"').join(' OR '), limit)
      : this.db.prepare("SELECT id FROM notes ORDER BY upper(path) IN ('USER.MD', 'MEMORY.MD') DESC, rowid DESC LIMIT ?")
        .all(limit)
    return hits.map(hit => {
      const note = this.read(sources, String(hit.id))
      return { ...note, text: excerpt(note.text, terms) }
    })
  }

  read(sources: Source[], id: string): Note {
    const hit = this.db.prepare('SELECT path FROM notes WHERE id = ?').get(id)
    if (!hit) throw new Error('记忆不存在或无权访问')
    const path = String(hit.path)
    const source = sources.find(item => key(item, path) === id)
    if (!source) throw new Error('记忆不存在或无权访问')
    return load(source, path)
  }

  write(sources: Source[], sourceId: string, title: string, text: string, id?: string): Note {
    const source = sources.find(item => item.id === sourceId)
    if (!source?.writable) throw new Error('资料集只读或无权访问')
    const path = id === undefined ? join('gw-assistant', randomUUID() + '.md') : managed(this.read([source], id).path)
    mkdirSync(join(checked(source), 'gw-assistant'), { recursive: true, mode: 0o700 })
    persist(source, path, title, text)
    const saved = load(source, path)
    if (id) this.db.prepare('DELETE FROM notes WHERE id = ?').run(id)
    this.index(saved, stampOf(source, path))
    return saved
  }

  forget(sources: Source[], id: string) {
    const note = this.read(sources, id)
    const source = sources.find(item => key(item, note.path) === id)
    if (!source?.writable) throw new Error('资料集只读或无权访问')
    unlinkSync(checked(source, managed(note.path)))
    this.db.prepare('DELETE FROM notes WHERE id = ?').run(id)
  }

  close() {
    this.db.close()
  }
}
