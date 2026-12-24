import { patrolDefaults } from './patrol-defaults.ts'
import { followDefaults } from './follow-defaults.ts'
// DSH provides the React instance and resolves browser plugins by their package name.
import type * as React from 'react'
import type {
  SessionPanelActivities,
  SessionPanelActivityItem,
} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import { css } from './styles.ts'

type Source = { id: string; path: string; writable: boolean }
type Overview = Awaited<ReturnType<import('./assistant.ts').Assistant['overview']>>
type Member = { workspaceId: string; sessionId?: string }
type Settings = {
  patrol?: typeof patrolDefaults
  briefing?: { mode: 'manual' | 'changes' | 'daily' | 'weekly'; time: string; day: number }
  groups?: { name: string; members: Member[] }[]
  reportMode?: 'active' | 'digest' | 'card' | 'board'
  digest?: { time: string; day?: number }
  quietHours?: { start: string; end: string; failures: boolean; decisions: boolean }
  followUp?: { minutes: number; automatic: number; questions: number }
  reportDelay?: number
  autoSummary?: boolean
  parallelSessions?: boolean
  scheduleMemory?: boolean
  scheduleTime?: string
  autoHide?: 'now' | 'hour' | 'day' | 'never'
  mode?: 'confirm' | 'assistant' | 'unrestricted'
  projects?: { root: string; preset: string; read: boolean }
  main: string
  sources: Source[]
  workspaces: { id: string; deliver: boolean; read?: boolean; continuous?: boolean }[]
}
const tabs = ['首页', '任务', '项目', '设置'] as const
type Tab = (typeof tabs)[number]
type PageLocation = {
  monitorSession?: string
  composer?: boolean
  tab: Tab
  projectId?: string
  offset?: number
  history?: boolean
  expanded?: string
  scroll?: number
  chatId?: string
}
type PageProps = {
  SessionProvider?: any
  renderSlot?: (name: string, props: object) => React.ReactNode
  embedded?: boolean
  monitor?: { sessionId: string; close?: () => void }
  initial?: PageLocation
  renderFactorySlot: (
    name: string,
    props: Record<string, unknown>,
    options: { fallback: React.ReactNode },
  ) => React.ReactNode
}
type Feed = Awaited<ReturnType<import('./assistant.ts').Assistant['monitor']>>
type Snapshot = {
  patrol?: { timeZone: string; items: Feed['reminders']; last?: number; failed?: boolean; unavailable?: number }
  plans: Awaited<ReturnType<import('./assistant.ts').Assistant['plans']>>
  planError?: string
  briefing?: { text: string; at: number; failed: boolean }
  pins: { workspaceId: string; sessionId?: string }[]
  personalDefaults: { projects: NonNullable<Settings['projects']>; memory?: Source }
  presets: { id: string; name?: string }[]
  settings: Settings
  revision: number
  workspaces: { id: string; name: string }[]
  sessions: {
    id: string
    workspaceId: string
    title: string
    assistant: boolean
    busy: boolean
    updatedAt?: number
  }[]
  drafts: {
    images?: { name?: string }[]
    id: string
    kind: 'message' | 'task' | 'write' | 'forget' | 'project' | 'schedule'
    feedback?: string
    when?: string
    preset?: string
    destination?: string
    edit?: { action: 'update' | 'delete' | 'pause' | 'resume' }
    projectName?: string
    parentDir?: string
    title: string
    callerId: string
    target: string
    body: string
    entry?: import('./memory.ts').Entry
    previous?: string
    noteId?: string
  }[]
  tasks: {
    goal?: { deadline?: number }
    follow?: { count: number; deadline?: number }
    questionLimit?: number
    id: string
    workspaceId: string
    sessionId: string
    title: string
    detail: string
    syncError?: string
    status: string
    answered?: boolean
    updatedAt: number
    receipt?: number
    hideAt?: number
    live?: Feed['tasks'][number]['live']
    ai?: string
    reportStatus?: 'spoken' | 'fallback'
    remindAt?: number
    reportProgress?: 'queued' | 'waiting'
    canHide: boolean
    summary: string
    brief?: string
  }[]
}
type Method = 'patrol' | 'pin' | 'snapshot' | 'save' | 'submit' | 'dismiss' | 'closeReview' | 'setHidden'
const pkg = 'dsh-gw-assistant'
const permissions = {
  none: ['不开放', '助理看不到这个工作区'],
  read: ['允许阅读', '看状态、对话和进度，不能交办'],
  manage: ['允许管理', '看状态、读对话和进度，也能交办和停止本轮'],
}
const namespace = 'gwAssistant'
const preset = 'gw-assistant'
const states: Record<string, string> = {
  pending: '待交办',
  delivered: '已送达',
  running: '执行中',
  blocked: '待处理',
  failed: '失败',
  cancelled: '已取消',
  review: '待核对',
  completed: '执行方报完成',
  partial: '部分完成',
  closed: '已结束跟踪',
}
const confirmLabels = {
  project: '确认创建',
  message: '确认发送',
  task: '确认交办',
  schedule: '确认定时操作',
  write: '确认写入',
  forget: '确认删除',
}
const methods: (
  | 'changes'
  | 'control'
  | 'ack'
  | Method
  | 'generateBrief'
  | 'overview'
  | 'home'
  | 'monitor'
)[] = [
  'changes',
  'pin',
  'control',
  'ack',
  'generateBrief',
  'patrol',
  'monitor',
  'home',
  'snapshot',
  'save',
  'submit',
  'dismiss',
  'closeReview',
  'setHidden',
  'overview',
]

// Typert sends a single named JSON argument. The host validates each method's input.
const codec = (name: string) => ({
  mode: 'strict',
  typeSymbol: pkg + '#' + name,
  create: () => ({ parse: (data: unknown) => data }),
})
const contribution = {
  package: pkg,
  descriptors: methods.map((method) => ({
    id: pkg + '#' + namespace + '/' + method,
    namespace,
    service: namespace,
    method,
    description: '私人助理 ' + method,
    invocation: { kind: 'direct' },
    ...(method === 'changes' ? { mode: 'stream', cancellation: { parameter: 'signal' } } : {}),
    parameters:
      method === 'changes'
        ? []
        : [
            {
              name: 'request',
              wire: 'request',
              source: 'json',
              description: 'request',
              codec: codec(method),
            },
          ],
    result: codec('Snapshot'),
  })),
}

function factory(require: (id: 'react') => typeof React) {
  const {
    createElement: h,
    createContext,
    useContext,
    useState,
    useEffect,
    useLayoutEffect,
    useRef,
    Fragment,
    useSyncExternalStore,
  } = require('react')
  const icon = (d: string, size = 18) =>
    h(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d }),
    )
  const mark = ({ size = 20 }: { size?: number }) =>
    icon('M12 2c1 6 4 9 10 10-6 1-9 4-10 10-1-6-4-9-10-10 6-1 9-4 10-10ZM19 3v4m-2-2h4', size)

  async function apply(ctx: any) {
    await ctx.remote.$mount(contribution)
    const remote = ctx.get('remote.' + namespace)
    const start = () => ctx.uiWorkspace.startSession(undefined, { agentPreset: preset })
    const open = (id: string) => ctx.uiWorkspace.openSession(id)

    let storeVersion = 0
    const watchers = new Set<(sessionId: string) => void>()
    const activity = (sessionId: string) => watchers.forEach((fn) => fn(sessionId))
    ctx.effect(() => {
      const stream = ctx.remote.$stream({
        name: pkg,
        open: (signal: AbortSignal) => remote.changes(signal),
        ended: () => new Error('助理更新通知已断开'),
      })
      async function listen() {
        for await (const item of stream) {
          item.accept()
          storeVersion++
          activity('')
        }
      }
      void listen().catch((error) => console.warn('助理同步失败', error))
      return () => stream.dispose()
    })
    ctx.remote.$on('api-session/added', () => {
      activity('')
    })
    ctx.remote.$on('api-session/removed', () => activity(''))
    ctx.remote.$on('api-session/status', activity)
    ctx.remote.$on('api-session/activity', activity)
    function projectRows(snap: Snapshot, filter: string) {
      const allowed = new Set(snap.settings.workspaces.map((g) => g.id))
      const group = snap.settings.groups?.find((g) => 'group:' + g.name === filter)
      return snap.sessions
        .filter(
          (s) =>
            !s.assistant &&
            allowed.has(s.workspaceId) &&
            (!filter ||
              (group
                ? group.members.some(
                    (m) => m.workspaceId === s.workspaceId && (!m.sessionId || m.sessionId === s.id),
                  )
                : s.workspaceId === filter)),
        )
        .sort((a, b) => Number(b.busy) - Number(a.busy) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    }
    function Controls({ live }: { live: Feed['tasks'][number]['live'] }) {
      const [note, setNote] = useState('')
      const [pending, setPending] = useState(false)
      if (!live) return null
      async function send(action: string) {
        setPending(true)
        try {
          const res = await remote.control({ ref: live!.ref, action })
          if (!res.ok) throw Error(res.error.message)
          setNote(res.value.notice)
          activity('')
        } catch (e) {
          setNote(e instanceof Error ? e.message : String(e))
        } finally {
          setPending(false)
        }
      }
      return h(
        'div',
        { className: 'gw-controls' },
        live.activity &&
          h('p', { style: { color: live.alert ? 'var(--gw-error)' : undefined } }, live.activity),
        live.stopping
          ? h('small', null, '正在停止，等待中断回执')
          : live.ref &&
              h(
                'div',
                { className: 'gw-row' },
                h(
                  'button',
                  {
                    type: 'button',
                    disabled: pending,
                    onClick: () => send('stop'),
                    style: { color: 'var(--gw-error)' },
                  },
                  '停止本轮',
                ),
                h(
                  'button',
                  { type: 'button', disabled: pending, onClick: () => send('report') },
                  '让它先汇报',
                ),
                live.managedTask &&
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'gw-link',
                      disabled: pending,
                      onClick: () => send(live.auto ? 'disarm' : 'arm'),
                    },
                    live.auto ? '关闭自动停止' : '重复时自动停止',
                  ),
                live.alert &&
                  live.managedTask &&
                  h(
                    'button',
                    { type: 'button', className: 'gw-link', disabled: pending, onClick: () => send('mute') },
                    '本次继续',
                  ),
              ),
        note && h('small', { role: 'status' }, note),
      )
    }
    // A mounted chat node can be far above the viewport. Keep the dock for unseen results.
    const visibleResults = new Set<Element>()
    const visibilityListeners = new Set<() => void>()
    function subscribeVisibility(fn: () => void) {
      visibilityListeners.add(fn)
      return () => {
        visibilityListeners.delete(fn)
      }
    }
    function visible(key: string) {
      return [...visibleResults].some((el) => el.getAttribute('data-result') === key)
    }
    function ReadButton({ report }: { report: Feed['reports'][number] }) {
      const [error, setError] = useState('')
      async function ack() {
        try {
          const res = await remote.ack({ taskId: report.taskId, receipt: report.receipt })
          if (!res.ok) throw Error(res.error.message)
          setError('')
          activity('')
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e))
        }
      }
      return h(
        Fragment,
        null,
        h(
          'button',
          {
            type: 'button',
            className: 'gw-link',
            title: report.archiveOnRead ? '已读后收进「已隐藏」，保留交办结果' : '标为已读',
            onClick: ack,
          },
          '已读',
        ),
        error && h('small', { role: 'alert' }, error),
      )
    }
    function Receipts({ sessionId }: { sessionId: string }) {
      const value = useFeed()
      const home = useContext(HomeContext)
      const report = useSyncExternalStore(subscribeVisibility, () =>
        typeof value === 'string'
          ? undefined
          : value.reports.find((r) => !visible(r.taskId + '/' + r.receipt)),
      )
      if (home || typeof value === 'string' || value.callerId !== sessionId) return null
      if (!report) {
        const item = value.reminders[0]
        if (sessionId !== value.main || !item) return null
        return h(
          'div',
          { className: 'gw-assist gw-embedded gw-receipt', role: 'status' },
          h(
            'div',
            { className: 'gw-strip' },
            h(
              'button',
              { type: 'button', className: 'gw-link', onClick: () => showPage({ tab: '首页' }) },
              h('b', null, '巡查 ', value.reminders.length, ' · ', item.type),
              '　',
              item.title,
              h('small', null, item.summary),
            ),
          ),
        )
      }
      return h(
        'div',
        { className: 'gw-assist gw-embedded gw-receipt', role: 'status' },
        h(
          'div',
          { className: 'gw-strip' },
          h(
            'button',
            {
              type: 'button',
              className: 'gw-link',
              onClick: () =>
                showPage({
                  tab: '任务',
                  expanded: report.taskId,
                  history: report.hidden,
                }),
            },
            h(
              'b',
              null,
              '回执 ',
              value.reports.length,
              ' · ',
              report.status === 'cancelled'
                ? '已中断'
                : report.status === 'running'
                  ? '疑似重复'
                  : states[report.status],
            ),
            '　',
            report.title,
            h('small', null, report.ai ? 'AI 总结 · ' + report.ai : report.summary),
          ),
          h(ReadButton, { report }),
        ),
      )
    }
    const resultKind = 'gw-assistant-result'
    ctx.uiConversation.events.register({
      kind: resultKind,
      target: 'chat',
      match: {
        'plugin:gw-assistant/result': (e: any) =>
          e.ignorable && typeof e.data?.taskId === 'string' && Number.isSafeInteger(e.data.receipt)
            ? { id: String(e.seq), role: 'start' }
            : null,
      },
      start: (_context: any, match: any) => match.event.data,
      update: (context: any) => context.state,
      buildViewNode: (context: any) =>
        context.start && {
          key: context.key,
          id: context.id,
          target: 'chat',
          kind: resultKind,
          anchorSeq: context.start.event.seq,
          location: { kind: 'session' },
          visibility: 'visible',
          data: context.state,
        },
    })
    function ResultMessage({
      sessionId,
      node,
    }: {
      sessionId: string
      node: { data: { taskId: string; receipt: number } }
    }) {
      const value = useFeed()
      const report =
        typeof value !== 'string' && value.callerId === sessionId
          ? value.messages[node.data.taskId]
          : undefined
      const el = useRef<HTMLDivElement>(null)
      const current = report?.receipt === node.data.receipt
      useEffect(() => {
        const card = el.current
        if (!current || !card || !report?.unread) return
        function mark(element: Element, show: boolean) {
          if (visibleResults.has(element) === show) return
          if (show) visibleResults.add(element)
          else visibleResults.delete(element)
          visibilityListeners.forEach((fn) => fn())
        }
        const observer = new IntersectionObserver((entries) => mark(card, entries.at(-1)!.isIntersecting))
        observer.observe(card)
        return () => {
          observer.disconnect()
          mark(card, false)
        }
      }, [current, report?.unread, node.data.receipt, node.data.taskId])
      if (!report || !current) return null
      if (report.reportStatus === 'spoken')
        return h(
          'div',
          { className: 'gw-assist gw-embedded gw-source' },
          h(
            'button',
            {
              type: 'button',
              className: 'gw-link',
              title: report.title,
              onClick: () => open(report.sessionId),
            },
            '↳ 来自 ',
            report.workspace ?? '执行会话',
            ' · 查看原文',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'gw-link',
              onClick: () => showPage({ tab: '任务', expanded: report.taskId, history: report.hidden }),
            },
            '查看任务',
          ),
          report.unread && report.status === 'review' && h(ReadButton, { report }),
        )
      const long = report.text.length > 260 || report.text.split('\n').length > 5
      const state = report.status === 'cancelled' ? '已中断' : states[report.status]
      const show = () => showPage({ tab: '任务', expanded: report.taskId, history: report.hidden })
      return h(
        'div',
        {
          ref: el,
          className: 'gw-assist gw-embedded gw-result',
          'data-result': report.taskId + '/' + report.receipt,
          'data-unread': report.unread,
        },
        h(
          'div',
          { className: 'gw-row' },
          h(
            'button',
            { type: 'button', className: 'gw-link gw-result-label', onClick: show },
            [
              report.reportStatus === 'fallback' ? '主动汇报未完成，已保留回执' : '交办结果',
              report.workspace,
              state,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
          h(
            'div',
            { className: 'gw-actions' },
            report.unread && h(ReadButton, { report }),
            h('button', { type: 'button', className: 'gw-link', onClick: show }, '查看任务'),
          ),
        ),
        h('strong', { title: report.title }, report.title.replace(/https?:\/\/\S+/g, '链接')),
        report.ai && h('div', null, '助理汇报 · ' + report.ai),
        long || report.ai
          ? h(
              Fragment,
              null,
              !report.ai && h('div', null, report.summary),
              h('details', null, h('summary', null, '展开执行方答复'), h('div', null, report.text)),
            )
          : h('div', null, report.text),
        h(
          'button',
          { type: 'button', className: 'gw-link gw-origin', onClick: () => open(report.sessionId) },
          '进入执行会话',
        ),
      )
    }
    ctx.slots.inject('conversation.chat.node', () =>
      ctx.slots.register({ name: 'conversation.chat.node', key: resultKind }, ResultMessage),
    )
    const dock = 'conversation.input.dock'
    ctx.slots.inject(dock, () => ctx.slots.register({ name: dock, id: pkg, order: -20 }, Receipts))

    function ProjectDetail({ session }: { session: Snapshot['sessions'][number] }) {
      const [expanded, setExpanded] = useState(false)
      const [status, setStatus] = useState<Overview['sessions'][number]['status']>()
      const [error, setError] = useState('')
      useEffect(() => {
        if (!expanded) return
        let current = true
        async function load() {
          try {
            const result = await remote.overview({
              workspaceId: session.workspaceId,
              sessionId: session.id,
              offset: 0,
            })
            if (!result.ok) throw Error(result.error.message)
            if (current) setStatus(result.value.sessions[0].status)
          } catch (e) {
            if (current) setError(e instanceof Error ? e.message : String(e))
          }
        }
        void load()
        return () => {
          current = false
        }
      }, [expanded, session.id, session.workspaceId])
      const active = status?.todos?.find((t: { status: string }) => t.status === 'in_progress')
      return h(
        'div',
        null,
        h(
          'button',
          {
            className: 'gw-link',
            'aria-expanded': expanded,
            onClick: () => {
              setExpanded(!expanded)
              setStatus(undefined)
              setError('')
            },
          },
          expanded ? '收起进度' : '查看进度',
        ),
        expanded &&
          (error
            ? h('p', { role: 'alert' }, error)
            : !status
              ? h('small', null, '正在读取…')
              : h(
                  'div',
                  { className: 'gw-body' },
                  h(Controls, { live: status.live }),
                  status.pending.length > 0 && h('strong', null, '等待处理'),
                  status.goal && h('p', null, '目标 · ', status.goal.objective),
                  ...[status.instructions.at(-1), status.lastRelay]
                    .filter((m) => m !== undefined)
                    .sort((a, b) => b.seq - a.seq)
                    .map((m) =>
                      h(
                        'div',
                        { key: m.seq },
                        h('small', null, m.role === 'relay' ? '会话转交' : '你的指令', ' · #', m.seq),
                        h('div', null, m.text, m.clipped && '…'),
                      ),
                    ),
                  active && h('p', null, '正在做 · ', active.content),
                  status.lastTool && h('p', null, status.lastTool.name, ' · ', status.lastTool.evidence),
                  status.lastReply
                    ? h('details', null, h('summary', null, '最近回复'), status.lastReply.text)
                    : !status.instructions.length &&
                        !status.goal &&
                        !status.lastRelay &&
                        h('p', null, '暂无进度'),
                )),
      )
    }
    function Page(host: PageProps) {
      const { embedded = false, initial, renderFactorySlot, monitor } = host
      const [scanning, setScanning] = useState(false)
      async function fullScan() {
        if (scanning) return
        setScanning(true)
        setError('')
        try {
          const result = await remote.patrol({ action: 'scan' })
          if (!result.ok) throw Error(result.error.message)
          setData((current) =>
            current?.revision === result.value.revision
              ? { ...current!, patrol: result.value.patrol }
              : current,
          )
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e))
        } finally {
          setScanning(false)
        }
      }
      const [generating, setGenerating] = useState(false)
      async function generateBrief() {
        if (generating) return
        setGenerating(true)
        setError('')
        try {
          const result = await remote.generateBrief({})
          if (!result.ok) throw Error(result.error.message)
          setData((current) =>
            current && current.revision === result.value.revision
              ? { ...current, briefing: result.value.briefing }
              : current,
          )
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e))
        } finally {
          setGenerating(false)
        }
      }
      const [picker, setPicker] = useState<'project' | number>()
      const [data, setData] = useState<Snapshot>()
      const [keepSchedules, setKeepSchedules] = useState(false)
      const [edit, setEdit] = useState<{ settings: Settings; revision: number }>()
      const [tab, setTab] = useState<Tab>(embedded ? '设置' : (initial?.tab ?? '首页'))
      const overview = !!monitor && tab === '首页'
      const composer = initial?.composer === true
      const [chatId, setChatId] = useState(initial?.chatId ?? '')
      const [watching, setWatching] = useState(false)
      const settingsTab = tab === '设置'
      const projectsTab = tab === '项目'
      const container = useRef<HTMLDivElement>(null)
      const restore = useRef(initial?.scroll)
      const overviewReady = useSyncExternalStore(subscribe, () =>
        overview ? feed?.callerId === monitor?.sessionId && !feed?.compact : false,
      )
      // DSH portals its directory browser to document.body, outside the native
      // modal's interactive subtree. Let the picker own focus until it closes.
      useLayoutEffect(() => {
        if (picker === undefined) return
        const drawer = container.current?.closest('dialog.gw-drawer') as HTMLDialogElement | null
        if (!drawer?.open) return
        drawer.close()
        drawer.show()
        return () => {
          if (!drawer.isConnected || !drawer.open) return
          drawer.close()
          drawer.showModal()
        }
      }, [picker])
      const reveal = useRef<string | undefined>(undefined)
      const requestId = useRef(0)
      const synced = useRef(storeVersion)
      const [reading, setReading] = useState(false)
      const [history, setHistory] = useState(initial?.history ?? false)
      const [collapsed, setCollapsed] = useState(false)
      const [expanded, setExpanded] = useState(initial?.expanded ?? '')
      const [projectId, setProjectId] = useState(initial?.projectId ?? '')
      const [offset, setOffset] = useState(initial?.offset ?? 0)
      const [pending, setPending] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      // The owner lookup is independent of the task receipts in snapshot().
      const [earlyMain, setEarlyMain] = useState('')
      useEffect(() => {
        if (!composer || data || tab !== '首页') return
        let live = true
        remote
          .home({})
          .then((res: any) => {
            if (live && res.ok && res.value) {
              updateMain(res.value)
              setEarlyMain(res.value)
            }
          })
          .catch((e: Error) => {
            if (live) setError(e.message)
          })
        return () => {
          live = false
        }
      }, [!!data, tab])
      const feedback = useRef<HTMLDivElement>(null)
      useEffect(() => {
        if (error || notice) feedback.current?.scrollIntoView({ block: 'center' })
      }, [error, notice])

      async function run(method: Method, request = {}) {
        const id = ++requestId.current
        const version = storeVersion
        setReading(method === 'snapshot')
        setPending(method !== 'snapshot')
        setError('')
        setNotice('')
        try {
          const result = await remote[method](request)
          if (id !== requestId.current) return
          if (!result.ok) throw new Error(result.error.message)
          synced.current = version
          const snapshot: Snapshot = result.value
          // The other device can archive or restore a result before this page opens.
          const focus = reveal.current ?? (!data && initial?.expanded)
          if (focus) {
            const target = snapshot.tasks.find((t) => t.id === focus)
            if (target) setHistory((target.hideAt ?? Infinity) <= Date.now())
          }
          setData(snapshot)
          const invalidFilter =
            projectId &&
            !snapshot.settings.groups?.some((g) => 'group:' + g.name === projectId) &&
            (!snapshot.settings.workspaces.some((w) => w.id === projectId) ||
              !snapshot.workspaces.some((w) => w.id === projectId))
          if (invalidFilter) {
            setProjectId('')
            setOffset(0)
          }
          if (!embedded || method === 'save') updateMain(result.value.settings.main)
          if (method !== 'snapshot') activity('')
          if (method === 'save') {
            setEdit(undefined)
            setKeepSchedules(false)
          }
          setNotice(
            {
              snapshot: '',
              pin: '',
              patrol: '',
              save: '设置已保存',
              submit: '操作已确认，请核对结果',
              dismiss: '已丢弃草稿',
              setHidden: '',
              closeReview: '已结束跟踪，目标会话未被中止',
            }[method],
          )
        } catch (err) {
          if (id === requestId.current) setError(err instanceof Error ? err.message : String(err))
        } finally {
          if (id === requestId.current) {
            setPending(false)
            setReading(false)
          }
        }
      }
      useEffect(() => {
        if (!overview) void run('snapshot')
      }, [])
      useEffect(() => {
        if (!container.current || (!overview && !data)) return
        if (reveal.current && tab === '任务' && !reading) {
          container.current.querySelector('.gw-expanded')?.scrollIntoView({ block: 'start' })
          reveal.current = undefined
        }
        if (restore.current === undefined || (overview && !overviewReady)) return
        container.current.scrollTop = restore.current
        restore.current = undefined
      }, [data, tab, reading, overview, overviewReady])

      // Refresh visible snapshots without overwriting unsaved settings or manual actions.
      useEffect(() => {
        if (overview || !data || (settingsTab && edit) || pending || reading || generating) return
        let stopped = false,
          loading = false
        let timer: number | undefined
        const refreshBoard = async () => {
          timer = undefined
          if (stopped || loading || document.hidden) return
          loading = true
          try {
            const version = storeVersion
            const result = await remote.snapshot({})
            if (stopped) return
            if (!result.ok) throw Error(result.error.message)
            synced.current = version
            updateMain(result.value.settings.main)
            setData(result.value)
          } catch (err) {
            loading = false
            if (!stopped) {
              synced.current = storeVersion
              setError(err instanceof Error ? err.message : String(err))
            }
          }
        }
        const tracked = new Set(data.tasks.filter((t) => !t.canHide).map((t) => t.sessionId))
        const changed = (sessionId: string) => {
          if (
            timer !== undefined ||
            (sessionId && (projectsTab || settingsTab)) ||
            (sessionId &&
              !tracked.has(sessionId) &&
              !data.sessions.some((s) => s.assistant && s.id === sessionId))
          )
            return
          timer = window.setTimeout(refreshBoard, 800)
        }
        watchers.add(changed)
        // A peer may have saved while a manual action or a slower read was in flight.
        if (synced.current !== storeVersion) changed('')
        document.addEventListener('visibilitychange', refreshBoard)
        const now = Date.now()
        const deadlines = data.tasks.flatMap((t) => (t.hideAt && t.hideAt > now ? [t.hideAt] : []))
        const expiry = deadlines.length
          ? window.setTimeout(refreshBoard, Math.min(...deadlines) - now + 1)
          : undefined
        const live =
          !error &&
          !projectsTab &&
          !settingsTab &&
          (data.tasks.some((t) => ['running', 'delivered', 'pending'].includes(t.status)) ||
            data.sessions.some((s) => s.assistant && s.busy))
        const follow = live
          ? window.setTimeout(refreshBoard, 8000)
          : !error && tab === '首页' && data.settings.briefing && data.settings.briefing.mode !== 'manual'
            ? window.setTimeout(refreshBoard, 60000)
            : undefined
        return () => {
          stopped = true
          watchers.delete(changed)
          document.removeEventListener('visibilitychange', refreshBoard)
          window.clearTimeout(timer)
          window.clearTimeout(expiry)
          window.clearTimeout(follow)
        }
      }, [data, tab, pending, reading, generating, error, edit])

      const refresh = () => run('snapshot')
      function selectTab(next: Tab, filter?: string) {
        if (next === tab && filter === undefined) return
        if (filter !== undefined) {
          setProjectId(filter)
          setOffset(0)
        }
        setTab(next)
        setNotice('')
        setError('')
        if (container.current) container.current.scrollTop = 0
        if (monitor && next === '首页') return
        if (next !== '设置' || !data || (monitor && !edit)) void refresh()
      }
      function position(): PageLocation {
        return {
          tab,
          composer,
          chatId,
          projectId,
          offset,
          history,
          expanded,
          scroll: container.current?.scrollTop,
        }
      }
      function inspect(id: string) {
        // Closing a native dialog hides its scroll box immediately.
        const from = position()
        monitor?.close?.()
        if (id === monitor?.sessionId) return
        visit(id, { ...from, monitorSession: monitor?.sessionId })
      }
      function viewTask(id?: string) {
        reveal.current = id
        setExpanded(id ?? '')
        setHistory(false)
        setCollapsed(false)
        selectTab('任务')
      }
      const main = data?.sessions.find((s) => s.id === data.settings.main && s.assistant)
      const homeId = data ? main?.id : earlyMain
      const chatting = tab === '首页' && !!homeId && homeId === chatId
      const button = (text: string, action: () => void, cls = '', graphic?: React.ReactNode) =>
        h('button', { type: 'button', className: cls, onClick: action, disabled: pending }, graphic, text)

      function reminders(snap: Snapshot) {
        const state = snap.patrol
        if (!state) return null
        return h(
          'section',
          { className: 'gw-patrol' },
          h(
            'div',
            { className: 'gw-row' },
            h('h3', null, '巡查提醒 ', h('small', null, state.items.length)),
            h(
              'button',
              {
                type: 'button',
                className: 'gw-link',
                disabled: scanning || pending,
                onClick: fullScan,
                title: '重新检查所有未排除的可读会话，调用默认模型',
              },
              scanning ? '巡查中…' : '全量巡查',
            ),
          ),
          state.failed && h('small', { role: 'alert' }, '模型未能完成评估，保留原始提示。'),
          !!state.unavailable && h('small', { role: 'alert' }, state.unavailable + ' 个会话暂时无法核对。'),
          !state.items.length &&
            h('p', null, state.last ? '暂时没有需要跟进的事项' : '按设置自动巡查，也可以手动检查。'),
          ...state.items.map((item) =>
            h(
              'article',
              { key: item.id },
              h(
                'div',
                { className: 'gw-row' },
                h(
                  'small',
                  null,
                  item.type,
                  ' · ',
                  snap.workspaces.find((w) => w.id === item.workspaceId)?.name,
                  ' / ',
                  item.title,
                ),
                button('查看会话', () => inspect(item.sessionId), 'gw-link'),
              ),
              h('p', null, item.summary),
              item.seq !== undefined &&
                h(
                  'details',
                  null,
                  h('summary', null, '查看依据'),
                  h('small', null, '用户原话摘录 · 记录序号 ', item.seq),
                  h('p', null, item.source),
                  item.revision && h('small', null, '最近改期 · 记录序号 ', item.revision.seq),
                  item.revision && h('p', null, item.revision.source),
                  item.weekOnly
                    ? h('small', null, '只约定了周次，未指定截止日期。')
                    : item.dayOnly && h('small', null, '未识别到具体时刻，按主机时区当天结束前估算。'),
                ),
              h(
                'div',
                { className: 'gw-row' },
                h(
                  'small',
                  null,
                  item.type === '临期' ? (item.dayOnly ? '预计日期 ' : '截止 ') : '',
                  new Date(item.at).toLocaleString('zh-CN', {
                    dateStyle: 'short',
                    timeStyle: item.dayOnly ? undefined : 'short',
                    timeZone: state.timeZone,
                  }),
                  item.weekOnly && ' 开始的一周',
                ),
                h(
                  'div',
                  { className: 'gw-actions' },
                  ...(
                    [
                      ['snooze', '明天提醒'],
                      ['ignore', '忽略本次'],
                      ['mute', '不再提醒'],
                    ] as const
                  ).map(([action, label]) =>
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'gw-link',
                        key: action,
                        disabled: pending,
                        onClick: () => void run('patrol', { action, id: item.id }),
                      },
                      label,
                    ),
                  ),
                ),
              ),
            ),
          ),
        )
      }

      function automation(snap: Snapshot, preview = false) {
        const list = snap.plans
        if (!list.length && !snap.planError) return null
        const display = preview ? list.filter((p) => p.next).slice(0, 3) : list
        if (!display.length && !snap.planError) return null
        return h(
          'section',
          { className: 'gw-schedules', 'aria-label': '自动化计划' },
          h(
            'div',
            { className: 'gw-row' },
            h('h3', null, preview ? '近期计划' : '定时任务', h('small', null, display.length)),
            button(
              '管理自动化任务',
              () => {
                monitor?.close?.()
                ctx.layout.selectPanel('schedules')
              },
              'gw-link',
            ),
          ),
          snap.planError && h('p', { role: 'alert' }, snap.planError),
          ...display.map((p) =>
            h(
              'div',
              { key: p.id, className: 'gw-row gw-plan' },
              h(
                'span',
                { title: p.target },
                h('strong', null, p.title),
                h('small', null, p.target.split(' · session-')[0], ' · ', p.rule),
              ),
              h(
                'span',
                null,
                p.running
                  ? '执行中'
                  : p.next
                    ? '下次 ' + new Date(p.next).toLocaleString()
                    : p.status === 'paused'
                      ? '已暂停'
                      : '已结束',
                !preview &&
                  h(
                    'small',
                    null,
                    p.owned ? '助理创建' : '原生计划',
                    p.lastDelivered ? ' · 最近送达 ' + new Date(p.lastDelivered).toLocaleString() : '',
                  ),
              ),
            ),
          ),
        )
      }

      function home(snap: Snapshot) {
        const tasks = snap.tasks.filter((t) => (t.hideAt ?? Infinity) > Date.now())
        const attention = tasks.filter(needsAction)
        const active = tasks.filter(inProgress)
        const brief = snap.briefing
        const pendingCount = attention.length + snap.drafts.length
        const message =
          brief?.text ||
          (pendingCount
            ? '有 ' + pendingCount + ' 项需要你处理。'
            : active.length
              ? active.length + ' 项任务进行中。想了解哪一项？'
              : '有什么想交给我？')
        const openTask = (id: string) => {
          setHistory(false)
          setCollapsed(false)
          setExpanded(id)
          selectTab('任务')
        }
        const section = (name: string, items: Snapshot['tasks'], drafts = false) =>
          h(
            'section',
            null,
            h(
              'div',
              { className: 'gw-row' },
              h('h3', null, name, h('small', null, drafts ? pendingCount : items.length)),
              button(
                '查看任务',
                () => {
                  setHistory(false)
                  setCollapsed(false)
                  selectTab('任务')
                },
                'gw-link',
              ),
            ),
            h(
              'div',
              { className: 'gw-grid' },
              drafts &&
                snap.drafts.length > 0 &&
                h(
                  'button',
                  { className: 'gw-glance', onClick: () => selectTab('任务') },
                  h('b', null, snap.drafts.length, ' 份草稿待确认'),
                  h('span', null, '核对内容与目标'),
                ),
              ...items
                .slice(0, 6)
                .map((t) =>
                  h(
                    'button',
                    { key: t.id, className: 'gw-glance', onClick: () => openTask(t.id) },
                    h(
                      'small',
                      { 'data-status': t.status },
                      states[t.status],
                      ' · ',
                      snap.workspaces.find((w) => w.id === t.workspaceId)?.name,
                    ),
                    h('b', null, t.title),
                    t.summary !== t.title && h('span', null, t.summary),
                  ),
                ),
            ),
          )
        const pins = snap.pins.flatMap((m) => {
          const w = snap.workspaces.find((w) => w.id === m.workspaceId)
          const s = m.sessionId
            ? snap.sessions.find((s) => s.workspaceId === m.workspaceId && s.id === m.sessionId)
            : undefined
          if (!w || !snap.settings.workspaces.some((g) => g.id === w.id) || (m.sessionId && !s)) return []
          return [
            {
              key: s?.id ?? w.id,
              label: s?.title ?? w.name,
              rows: s ? [s] : projectRows(snap, w.id),
              go: () => (s ? inspect(s.id) : selectTab('项目', w.id)),
            },
          ]
        })
        const links = [
          ...(snap.settings.groups ?? [])
            .filter((g) => g.members.length > 0)
            .map((g) => ({
              key: 'group:' + g.name,
              label: g.name,
              rows: projectRows(snap, 'group:' + g.name),
              go: () => selectTab('项目', 'group:' + g.name),
            })),
          ...pins,
        ]
        return h(
          'div',
          { className: 'gw-home' },
          main
            ? composer && h(Composer, { key: main.id, id: main.id, host, text: message, chatting, setChatId })
            : h(
                'div',
                { className: 'gw-blank' },
                h('h3', null, '选择一个主会话'),
                h('p', null, '已有助理会话可以直接绑定，草稿和历史将保留在 DSH。'),
                button('选择主会话', () => selectTab('设置'), 'gw-link'),
              ),
          chatting &&
            h(
              'button',
              {
                type: 'button',
                className: 'gw-watch',
                'aria-expanded': watching,
                onClick: () => setWatching(!watching),
              },
              h('span', null, pendingCount + ' 待处理 · ' + active.length + ' 进行中'),
              h('span', null, watching ? '收起监视' : '展开监视'),
              icon(watching ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6', 15),
            ),
          h(
            'aside',
            { className: watching ? 'gw-overview gw-watching' : 'gw-overview', 'aria-label': '任务与关注' },
            main &&
              h(
                'div',
                { className: 'gw-row gw-brief' },
                brief?.text
                  ? h(
                      'details',
                      null,
                      h(
                        'summary',
                        null,
                        '简报 · ',
                        new Date(brief.at).toLocaleString('zh-CN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        }),
                      ),
                      h('p', null, brief.text),
                    )
                  : h('small', null, '主会话 · ', main.title),
                tasks.some((t) => snap.settings.workspaces.some((w) => w.read && w.id === t.workspaceId)) &&
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'gw-link',
                      disabled: generating,
                      onClick: generateBrief,
                      title: '调用 DSH 默认模型，使用模型额度',
                    },
                    generating ? '正在生成…' : '生成简报',
                  ),
              ),
            brief?.failed &&
              h(
                'small',
                null,
                brief.text ? '上次生成失败，保留了此前的简报。' : '上次生成失败，请检查默认模型。',
              ),
            reminders(snap),
            automation(snap, true),
            pendingCount > 0 && section('待你处理', attention, true),
            active.length > 0 && section('进行中', active),
            !pendingCount &&
              !active.length &&
              h(
                'div',
                { className: 'gw-row gw-idle' },
                h('p', null, '当前没有待办任务'),
                button('任务记录', () => selectTab('任务'), 'gw-link'),
              ),
            h(
              'section',
              null,
              h(
                'div',
                { className: 'gw-row' },
                h('h3', null, '关注与分组'),
                button('全部项目', () => selectTab('项目', ''), 'gw-link'),
              ),
              !links.length && h('p', null, '在项目中关注常用工作区或会话，进度会显示在这里。'),
              h(
                'div',
                { className: 'gw-grid' },
                ...links.map((l) =>
                  h(
                    'button',
                    { key: l.key, className: 'gw-glance', onClick: l.go },
                    h('b', null, l.label),
                    h(
                      'span',
                      null,
                      l.rows.length,
                      ' 个会话 · ',
                      l.rows.filter((s) => s.busy).length,
                      ' 个运行中',
                    ),
                  ),
                ),
              ),
            ),
          ),
        )
      }

      function board(snap: Snapshot) {
        const now = Date.now()
        const hidden = snap.tasks.filter((t) => t.hideAt !== undefined && t.hideAt <= now)
        const current = snap.tasks.filter((t) => t.hideAt === undefined || t.hideAt > now)
        const groups = [
          {
            title: '正在进行',
            items: current.filter(inProgress),
          },
          {
            title: '需要你处理',
            items: current.filter(needsAction),
          },
          { title: '已结束', items: current.filter((t) => !inProgress(t) && !needsAction(t)) },
        ]
        const visible = history ? [{ title: '已隐藏', items: hidden }] : groups
        const switchList = (v: boolean) => {
          setHistory(v)
          setExpanded('')
          setCollapsed(false)
        }
        function tile(task: Snapshot['tasks'][number]) {
          const session = snap.sessions.find((s) => s.id === task.sessionId)
          const workspace = snap.workspaces.find((w) => w.id === task.workspaceId)
          const time = new Date(task.updatedAt)
          const full = expanded === task.id
          const until = task.goal?.deadline ?? task.follow?.deadline
          const deadline = until && new Date(until)
          const showSession =
            !session || (session.title !== task.title && session.title !== (full ? task.brief : task.summary))
          return h(
            'article',
            { key: task.id, className: 'gw-task' + (full ? ' gw-expanded' : '') },
            h(
              'div',
              { className: 'gw-row gw-cardtop' },
              h(
                'span',
                { className: 'gw-badge', 'data-status': task.status },
                states[task.status] ?? '待核对',
              ),
              task.canHide &&
                button(
                  history ? '恢复' : '隐藏',
                  () => run('setHidden', { taskId: task.id, hidden: !history }),
                  'gw-link gw-quiet',
                ),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'gw-cardtext',
                'aria-expanded': full,
                onClick: () => setExpanded(full ? '' : task.id),
              },
              h('span', { className: 'gw-title' }, task.title),
              h(
                'span',
                { className: 'gw-place' },
                workspace?.name,
                showSession && ' / ' + (session?.title ?? '会话不可用'),
              ),
              !full && task.summary !== task.title && h('span', { className: 'gw-summary' }, task.summary),
              (task.goal || task.follow) &&
                h(
                  'span',
                  { className: 'gw-place gw-budget' },
                  task.follow ? '补问 ' + task.follow.count + '/' + task.questionLimit + ' 次' : '原生目标',
                  deadline
                    ? ' · 截止 ' +
                        (full || deadline.toDateString() !== new Date(now).toDateString()
                          ? deadline.toLocaleString('zh-CN', {
                              month: 'numeric',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : deadline.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }))
                    : '',
                ),
              task.reportProgress &&
                h(
                  'span',
                  { className: 'gw-place' },
                  task.reportProgress === 'waiting'
                    ? '回传中，等待助理答复'
                    : task.remindAt && task.remindAt > Date.now() + 60000
                      ? '预计 ' +
                        new Date(task.remindAt).toLocaleString('zh-CN', {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        }) +
                        ' 汇报'
                      : '等待回传给助理',
                ),
              h(
                'span',
                { className: 'gw-more' },
                full ? '收起详情' : '查看详情',
                icon(full ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6', 13),
              ),
            ),
            full &&
              h(
                'div',
                { className: 'gw-body' },
                task.reportStatus === 'fallback' && h('p', null, '主动汇报未完成，请查看以下原始回执。'),
                task.brief && task.brief !== task.title && h('p', null, '交办目标 · ', task.brief),
                task.ai && h('p', null, 'AI 总结 · ', task.ai),
                task.syncError && h('p', { role: 'alert' }, task.syncError),
                task.detail,
              ),
            h(Controls, { live: task.live }),
            task.status === 'review' &&
              session &&
              !session.busy &&
              button(
                '已核对，结束跟踪',
                () => run('closeReview', { taskId: task.id, receipt: task.receipt }),
                'gw-link',
              ),
            h(
              'div',
              { className: 'gw-row gw-cardfoot' },
              h(
                'time',
                { dateTime: time.toISOString(), title: time.toLocaleString('zh-CN') },
                time.toDateString() === new Date(now).toDateString()
                  ? time.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
                  : time.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }),
              ),
              session && button('进入会话', () => inspect(session.id), 'gw-link'),
            ),
          )
        }
        return h(
          'div',
          null,
          automation(snap),
          snap.drafts.length > 0 &&
            h(
              'section',
              { 'aria-label': '待确认' },
              h('h3', null, '待你确认', h('small', null, snap.drafts.length)),
              ...snap.drafts.map((d) => {
                const send = d.kind === 'task' || d.kind === 'message'
                const caller = snap.sessions.find((s) => s.id === d.callerId)
                const scope =
                  d.entry?.category === 'project'
                    ? d.entry.members
                        .map((m) => {
                          const workspace =
                            snap.workspaces.find((w) => w.id === m.workspaceId)?.name ?? m.workspaceId
                          const session = snap.sessions.find((s) => s.id === m.sessionId)
                          return m.sessionId ? workspace + ' / ' + (session?.title || m.sessionId) : workspace
                        })
                        .join('、')
                    : undefined
                return h(
                  'article',
                  { className: 'gw-draft', key: d.id },
                  h(
                    'h4',
                    null,
                    d.kind === 'task' ? '交办并跟踪' : d.kind === 'message' ? '单次消息' : d.title,
                  ),
                  h('p', null, '来自 ', caller?.title || d.callerId),
                  d.kind === 'schedule'
                    ? h(
                        'p',
                        null,
                        d.edit
                          ? { pause: '暂停', resume: '恢复', delete: '删除', update: '修改' }[d.edit.action]
                          : '创建',
                        ' · ',
                        d.when,
                        ' · ',
                        d.target,
                        d.preset ? ' · ' + d.preset : '',
                        d.destination === 'fresh' ? ' · 每次新建' : '',
                        d.edit
                          ? ''
                          : d.feedback === 'main'
                            ? ' · 每次回传'
                            : d.feedback === 'brief'
                              ? ' · 仅看板和简报'
                              : ' · 异常回传',
                      )
                    : d.kind === 'project'
                      ? h('p', null, '创建于 ', d.parentDir ?? snap.settings.projects?.root, '/', d.target)
                      : h('p', null, send ? '发往 ' : '资料位置 ', d.target),
                  d.entry &&
                    h(
                      'p',
                      null,
                      scope
                        ? '项目交接 · ' + scope
                        : d.entry.category === 'fact'
                          ? '个人档案 · 已确认事实'
                          : '个人档案 · 待核实推测',
                    ),
                  d.kind === 'write' &&
                    d.noteId &&
                    h(
                      'details',
                      null,
                      h('summary', null, '查看覆盖前的正文'),
                      h('div', { className: 'gw-body' }, d.previous),
                    ),
                  h('div', { className: 'gw-body' }, d.body || '仅创建空会话'),
                  d.images?.length
                    ? h(
                        'p',
                        null,
                        '随附图片 ' +
                          d.images.length +
                          ' 张 · ' +
                          d.images.map((image, i) => image.name || '图片 ' + (i + 1)).join('、'),
                      )
                    : null,
                  h(
                    'p',
                    null,
                    d.kind === 'schedule'
                      ? d.edit?.action === 'delete'
                        ? '删除计划及投递历史，已入队的消息不会撤回。'
                        : '按 DSH 主机时区执行。运行将使用目标会话权限和模型额度。'
                      : d.kind === 'project'
                        ? '将新建目录、工作区和首个会话。有任务时会立即发送并跟踪。'
                        : send
                          ? '可能唤醒目标会话。请核对收件人及内容，避免转交私人资料。'
                          : d.kind === 'forget'
                            ? '将删除上述笔记，无法在此撤销。'
                            : '将保存上述内容，供其他助理会话查阅。',
                  ),
                  h(
                    'div',
                    { className: 'gw-actions' },
                    button('丢弃', () => run('dismiss', { draftId: d.id })),
                    button(
                      confirmLabels[d.kind],
                      () => run('submit', { draftId: d.id }),
                      d.kind === 'forget' ? 'gw-delete' : 'gw-primary',
                    ),
                  ),
                )
              }),
            ),
          h(
            'section',
            { 'aria-label': '任务看板' },
            h(
              'div',
              { className: 'gw-row gw-boardhead' },
              h(
                'h3',
                null,
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'gw-collapse',
                    'aria-expanded': !collapsed,
                    onClick: () => setCollapsed(!collapsed),
                  },
                  '任务看板',
                  icon(collapsed ? 'M9 6l6 6-6 6' : 'M6 9l6 6 6-6', 16),
                ),
              ),
              h(
                'div',
                { className: 'gw-switch' },
                button('当前 ' + current.length, () => switchList(false), !history ? 'gw-on' : ''),
                button('已隐藏 ' + hidden.length, () => switchList(true), history ? 'gw-on' : ''),
              ),
            ),
            !collapsed &&
              visible
                .filter((g) => g.items.length)
                .map((g) =>
                  h(
                    'div',
                    { className: 'gw-lane', key: g.title },
                    h('h4', null, g.title, h('small', null, g.items.length)),
                    h('div', { className: 'gw-grid' }, ...g.items.map(tile)),
                  ),
                ),
            !collapsed &&
              !visible.some((g) => g.items.length) &&
              h(
                'div',
                { className: 'gw-blank' },
                h(
                  'h4',
                  null,
                  history ? '暂无隐藏任务' : hidden.length ? '当前没有待办任务' : '还没有跟踪中的任务',
                ),
                history
                  ? h('p', null, '隐藏的任务可以随时恢复。')
                  : hidden.length
                    ? button('查看隐藏任务', () => switchList(true), 'gw-link')
                    : h('p', null, '在助理会话里交办一件事，再回到这里查看进度。'),
                !history &&
                  !snap.settings.workspaces.some((w) => w.deliver) &&
                  button('设置可交办的工作区', () => selectTab('设置'), 'gw-link'),
              ),
            !collapsed &&
              snap.tasks.length > 0 &&
              h(
                'p',
                { className: 'gw-hint' },
                history
                  ? '恢复后会保留在当前列表，直到你再次隐藏。'
                  : '已读的交付结果收进「已隐藏」。未读的完成任务' +
                      { now: '立即隐藏', hour: '保留 1 小时', day: '保留 24 小时', never: '始终显示' }[
                        snap.settings.autoHide ?? 'hour'
                      ] +
                      '，可在设置中调整。',
              ),
          ),
        )
      }

      function projects(snap: Snapshot) {
        function pinButton(workspaceId: string, sessionId?: string) {
          const pinned = snap.pins.some((p) => p.workspaceId === workspaceId && p.sessionId === sessionId)
          return button(
            (pinned ? '取消关注' : '关注') + (sessionId ? '会话' : '工作区'),
            () => run('pin', { workspaceId, sessionId, pinned: !pinned }),
            'gw-link',
          )
        }
        const grants = snap.workspaces.filter((w) => snap.settings.workspaces.some((g) => g.id === w.id))
        const names = new Map(grants.map((w) => [w.id, w.name]))
        const group = snap.settings.groups?.find((g) => 'group:' + g.name === projectId)
        const rows = projectRows(snap, projectId)
        const position = Math.min(offset, Math.max(0, Math.floor((rows.length - 1) / 10) * 10))
        const running = rows.filter((s) => s.busy).length
        return h(
          'section',
          { 'aria-label': '项目概览' },
          h(
            'div',
            { className: 'gw-row' },
            h('h3', null, '项目概览'),
            h(
              'select',
              {
                'aria-label': '筛选工作区',
                value: projectId,
                disabled: pending,
                onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                  setProjectId(e.target.value)
                  setOffset(0)
                },
              },
              h('option', { value: '' }, '全部工作区'),
              ...(snap.settings.groups ?? []).map((g) =>
                h('option', { key: 'group:' + g.name, value: 'group:' + g.name }, '分组 · ' + g.name),
              ),
              ...grants.map((w) => h('option', { value: w.id, key: w.id }, w.name)),
            ),
          ),
          h(
            'div',
            { className: 'gw-row' },
            h('p', null, rows.length, ' 个会话 · ', running, ' 个运行中'),
            projectId && !group && pinButton(projectId),
            button(
              '管理分组',
              () => {
                selectTab('设置')
                requestAnimationFrame(() => container.current?.querySelector('.gw-groups')?.scrollIntoView())
              },
              'gw-link',
            ),
          ),
          !rows.length && h('div', { className: 'gw-blank' }, '暂无可见会话，请在设置中选择工作区。'),
          ...rows.slice(position, position + 10).map((s) => {
            const busy = s.busy
            const updated = s.updatedAt
            return h(
              'article',
              { key: s.id, className: 'gw-task' },
              h(
                'div',
                { className: 'gw-row' },
                h('h4', null, s.title),
                h(
                  'span',
                  { className: 'gw-badge', 'data-status': busy ? 'running' : '' },
                  busy ? '运行中' : '空闲',
                ),
              ),
              h('p', null, names.get(s.workspaceId), ' · ', s.id.slice(-6)),
              snap.settings.workspaces.some((g) => g.id === s.workspaceId && g.read)
                ? h(ProjectDetail, { key: s.id + ':' + snap.revision, session: s })
                : h('p', null, '仅状态'),
              h(
                'div',
                { className: 'gw-row' },
                h(
                  'small',
                  null,
                  updated
                    ? new Date(updated).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
                    : '',
                ),
                pinButton(s.workspaceId, s.id),
                button('进入会话', () => inspect(s.id), 'gw-link'),
              ),
            )
          }),
          h(
            'div',
            { className: 'gw-actions' },
            position > 0 && button('上一页', () => setOffset(position - 10)),
            rows.length > position + 10 && button('下一页', () => setOffset(position + 10)),
          ),
        )
      }

      function settings(snap: Snapshot) {
        const defaults = snap.personalDefaults
        const recommended = (current: Settings): Settings => ({
          ...current,
          mode: 'assistant',
          projects: current.projects ?? defaults.projects,
          sources: current.sources.length || !defaults.memory ? current.sources : [defaults.memory],
        })
        const fresh = snap.revision === 0
        const saved = snap.settings
        const oldProject = saved.projects?.read === false
        const initial = oldProject ? { ...saved, projects: undefined } : saved
        const value = edit?.settings ?? (fresh ? recommended(initial) : initial)
        const groups = value.groups ?? []
        const limits = value.followUp ?? followDefaults
        const digest = value.digest ?? { time: '09:00' }
        const patrol = value.patrol
        const quiet = value.quietHours
        const frequency = value.briefing ?? { mode: 'manual' as const, day: 1, time: '09:00' }
        const project = value.projects
        const change = (patch: Partial<Settings>) => {
          if (patch.workspaces) setKeepSchedules(false)
          setEdit({ settings: { ...value, ...patch }, revision: edit?.revision ?? snap.revision })
          setNotice('')
        }
        const update = (i: number, patch: Partial<Source>) =>
          change({
            sources: value.sources.map((row, index) => (i === index ? { ...row, ...patch } : row)),
          })
        const mainOptions = snap.sessions.filter((s) => s.assistant)
        const workspaceName = (id: string) => snap.workspaces.find((w) => w.id === id)?.name ?? id
        const grants = snap.workspaces
        const revokedPlans = snap.plans.filter(
          (p) =>
            p.owned &&
            p.status === 'active' &&
            !value.workspaces.some((w) => w.id === p.workspaceId && w.deliver && w.read),
        )
        const expired = value.workspaces.filter((w) => !grants.some((x) => x.id === w.id)).length
        const close = () => setPicker(undefined)
        return h(
          Fragment,
          null,
          picker !== undefined &&
            renderFactorySlot(
              'directory.browser',
              {
                open: true,
                busy: pending,
                onCancel: close,
                onError: (message: string) => {
                  close()
                  setError(message)
                },
                onPicked: (path: string) => {
                  if (picker === 'project' && project) change({ projects: { ...project, root: path } })
                  if (typeof picker === 'number') update(picker, { path })
                  close()
                },
              },
              {
                fallback: h(
                  'div',
                  { className: 'gw-alert' },
                  '当前宿主没有目录选择器，请手填绝对路径。',
                  button('关闭', close),
                ),
              },
            ),
          h(
            'form',
            {
              onSubmit(e: React.FormEvent) {
                e.preventDefault()
                if (quiet && quiet.start === quiet.end) return setNotice('免打扰开始和结束时间不能相同')
                void run('save', {
                  settings: value,
                  keepSchedules: revokedPlans.length > 0 && keepSchedules,
                  revision: edit?.revision ?? snap.revision,
                })
              },
            },
            h(
              'fieldset',
              { disabled: pending },
              expired > 0 && h('p', null, `保存时将移除 ${expired} 个已失效工作区的授权。`),
              h(
                'div',
                { className: 'gw-block' },
                h(
                  'div',
                  { className: 'gw-row' },
                  h('h3', null, '执行方式'),
                  !fresh && button('使用个人推荐', () => change(recommended(value)), 'gw-link'),
                ),
                h(
                  'p',
                  null,
                  fresh
                    ? '已预填个人推荐，保存后生效。'
                    : '个人推荐会切换到助理模式，补齐未设置的项目和记忆目录，保留原工作区权限。',
                ),
                h(
                  'select',
                  {
                    'aria-label': '执行方式',
                    value: value.mode ?? 'confirm',
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                      change({ mode: e.target.value as Settings['mode'] }),
                  },
                  h('option', { value: 'confirm' }, '逐项确认'),
                  h('option', { value: 'assistant' }, '助理模式'),
                  h('option', { value: 'unrestricted' }, '无限制模式'),
                ),
                h(
                  'p',
                  null,
                  value.mode === 'unrestricted'
                    ? '授权范围内的消息和交办直接发送。说「只起草」或「先别发」可留稿。助理也可补充要求和新建项目。部署、重启等指令也会直接发送，目标会话可能立即执行并消耗额度。敏感记忆写入和删除笔记仍需确认。DSH 工具权限保持不变。'
                    : value.mode === 'assistant'
                      ? '普通偏好、明确的原话交办和已授权的新项目可直接执行。删除、敏感内容或目标不清时保留草稿。'
                      : '新建项目、写记忆、发送消息和交办都需要在「任务」页确认。',
                ),
                h(
                  'p',
                  null,
                  '私人助理也可使用标准模式的终端、文件和网络工具。这里的交办设置不限制原生工具，请在 DSH 中管理工具权限。',
                ),
                h(
                  'label',
                  null,
                  h('input', {
                    type: 'checkbox',
                    checked: !!value.parallelSessions,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                      change({ parallelSessions: e.target.checked }),
                  }),
                  '允许同一工作区的不同会话并行执行',
                ),
                h(
                  'p',
                  null,
                  '不同工作区可同时交办。开启后，同一目录下的会话也可能同时修改文件，请避免让它们改动同一文件。',
                ),
              ),
              h(
                'div',
                { className: 'gw-block' },
                h('h3', null, '跟进与原生目标'),
                h(
                  'p',
                  null,
                  '明确要求验证却缺少依据时，助理可向原会话补问。没有新进展就停止。自动追问和目标续行会消耗模型额度。逐项确认模式下不自动追问。',
                ),
                h(
                  'p',
                  null,
                  '单项设置可写在消息开头。普通交办用「【预算 15分钟 自动交办1次】」，创建原生目标用「【预算 15分钟 3轮】」。普通交办到期停止补问，原生目标到期暂停。',
                ),
                ...(
                  [
                    ['questions', '最多补问次数', [0, 1, 2, 3, 5, 10, 20]],
                    ['automatic', '自动交办上限', [1, 3, 5, 10, 20, 50, 0]],
                    ['minutes', '每项跟进时限', [5, 15, 30, 60, 120, 240, 480, 1440, 0]],
                  ] as const
                ).map(([key, label, options]) =>
                  h(
                    'label',
                    { key },
                    label,
                    h(
                      'select',
                      {
                        'aria-label': label,
                        value: limits[key],
                        onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                          change({ followUp: { ...limits, [key]: Number(e.target.value) } }),
                      },
                      ...Array.from(new Set<number>([...options, limits[key]])).map((n) =>
                        h(
                          'option',
                          { key: n, value: n },
                          n
                            ? n + (key === 'minutes' ? ' 分钟' : ' 次')
                            : key === 'questions'
                              ? '关闭补问'
                              : '不限',
                        ),
                      ),
                    ),
                  ),
                ),
                h(
                  'p',
                  null,
                  '首次交办不计数，补问同时占用两项次数。原生 Goal 轮次由 DSH 单独管理。时限从新交办或启动目标时计算，到期只暂停仍属本次的目标。',
                ),
                h('h4', null, '默认持续推进'),
                h(
                  'p',
                  null,
                  '勾选后，直接交给已有会话的普通文字任务默认使用原生 Goal。说「这次只做一次」可临时关闭。新会话、图片和单次消息仍按普通方式投递。',
                ),
                ...value.workspaces
                  .filter((w) => w.read && w.deliver && grants.some((g) => g.id === w.id))
                  .map((w) =>
                    h(
                      'label',
                      { key: w.id },
                      h('input', {
                        type: 'checkbox',
                        checked: !!w.continuous,
                        'aria-label': workspaceName(w.id) + '默认持续推进',
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                          change({
                            workspaces: value.workspaces.map((x) =>
                              x.id === w.id ? { ...x, continuous: e.target.checked } : x,
                            ),
                          }),
                      }),
                      workspaceName(w.id),
                    ),
                  ),
              ),
              h(
                'div',
                { className: 'gw-block gw-project-config' },
                h('h3', null, '新建项目'),
                h(
                  'p',
                  null,
                  '助理创建的工作区自动设为「允许管理」，可以阅读会话和交办任务。已有目录不会被接管。',
                ),
                oldProject &&
                  !project &&
                  h('p', null, '旧设置未授权阅读，新建项目已暂停。需要时请重新勾选。'),
                h(
                  'label',
                  null,
                  h('input', {
                    type: 'checkbox',
                    checked: !!project,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                      change({
                        projects: e.target.checked
                          ? { ...(saved.projects ?? defaults.projects), read: true }
                          : undefined,
                      }),
                  }),
                  '允许助理新建项目',
                ),
                project &&
                  h(
                    'div',
                    { className: 'gw-project-fields' },
                    h(
                      'div',
                      { className: 'gw-row' },
                      h('label', { htmlFor: 'gw-project-root' }, '默认项目目录'),
                      button('选择默认目录', () => setPicker('project'), 'gw-link'),
                    ),
                    h(
                      'div',
                      null,
                      h('input', {
                        required: true,
                        id: 'gw-project-root',
                        title: project.root,
                        value: project.root,
                        spellCheck: false,
                        placeholder: '/home/user/Projects',
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                          change({ projects: { ...project, root: e.target.value } }),
                      }),
                    ),
                    h(
                      'label',
                      null,
                      '首个会话预设',
                      h(
                        'select',
                        {
                          required: true,
                          value: project.preset,
                          onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                            change({ projects: { ...project, preset: e.target.value } }),
                        },
                        h('option', { value: '' }, '请选择预设'),
                        ...snap.presets.map((p) =>
                          h('option', { key: p.id, value: p.id }, p.name ? p.name + ' · ' + p.id : p.id),
                        ),
                      ),
                    ),
                    h(
                      'p',
                      null,
                      '没指定位置时才用默认目录。保存时可自动创建推荐的 DSH-Projects。其他位置请指定 DSH 主机已有的父目录。新会话可使用预设的工具和模型额度。',
                    ),
                    h('p', null, '例如「在 /mnt/nas/项目 下新建项目晨星，整理需求清单」。'),
                  ),
              ),
              h(
                'div',
                { className: 'gw-block' },
                h('h3', null, '主会话'),
                h(
                  'select',
                  {
                    'aria-label': '主会话',
                    value: value.main,
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) => change({ main: e.target.value }),
                  },
                  h('option', { value: '' }, '暂不指定'),
                  value.main &&
                    !mainOptions.some((s) => s.id === value.main) &&
                    h('option', { value: value.main, disabled: true }, '会话已不可用，请重新选择'),
                  ...mainOptions.map((s) =>
                    h(
                      'option',
                      { key: s.id, value: s.id },
                      workspaceName(s.workspaceId) + ' / ' + (s.title || '未命名') + ' · ' + s.id.slice(-6),
                    ),
                  ),
                ),
                h(
                  'p',
                  null,
                  mainOptions.length
                    ? '从侧栏「私人助理」进入这个会话。'
                    : '先用「私人助理」预设建立会话，再回来选择。',
                ),
              ),
              h(
                'div',
                { className: 'gw-block' },
                h(
                  'div',
                  { className: 'gw-row' },
                  h('h3', null, '记忆目录'),
                  button(
                    '添加目录',
                    () => change({ sources: [...value.sources, { id: '', path: '', writable: false }] }),
                    'gw-link',
                    icon('M12 5v14M5 12h14', 15),
                  ),
                ),
                h('p', null, '只选择可提供给模型的 Markdown 资料。保存时自动创建缺失的推荐目录 DSH-Memory。'),
                !value.sources.length &&
                  !defaults.memory &&
                  h('p', null, 'DSH-Memory 已存在。如需使用，请手动添加目录。'),
                ...value.sources.map((s, i) =>
                  h(
                    'div',
                    { key: i, className: 'gw-source' },
                    h('input', {
                      'aria-label': '目录名称',
                      placeholder: '目录名称',
                      value: s.id,
                      required: true,
                      onChange: (e: React.ChangeEvent<HTMLInputElement>) => update(i, { id: e.target.value }),
                    }),
                    h(
                      'div',
                      { className: 'gw-row' },
                      h('input', {
                        'aria-label': '绝对路径',
                        placeholder: '/home/user/notes',
                        title: s.path,
                        value: s.path,
                        required: true,
                        spellCheck: false,
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                          update(i, { path: e.target.value }),
                      }),
                      button('选择记忆目录', () => setPicker(i), 'gw-link'),
                    ),
                    h(
                      'div',
                      { className: 'gw-row' },
                      h(
                        'label',
                        null,
                        h('input', {
                          type: 'checkbox',
                          checked: s.writable,
                          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                            update(i, { writable: e.target.checked }),
                        }),
                        '允许写入助理笔记',
                      ),
                      button(
                        '移除',
                        () => change({ sources: value.sources.filter((_, n) => i !== n) }),
                        'gw-link gw-danger',
                      ),
                    ),
                  ),
                ),
              ),
              h(
                'div',
                { className: 'gw-block gw-project-fields' },
                h('h3', null, '任务回执'),
                h(
                  'select',
                  {
                    'aria-label': '任务反馈方式',
                    value: value.reportMode ?? 'active',
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                      change({ reportMode: e.target.value as Settings['reportMode'] }),
                  },
                  h('option', { value: 'active' }, '助理主动汇报'),
                  h('option', { value: 'digest' }, '定期汇报'),
                  h('option', { value: 'card' }, '卡片回执'),
                  h('option', { value: 'board' }, '仅看板'),
                ),
                (value.reportMode ?? 'active') === 'active'
                  ? h(
                      Fragment,
                      null,
                      h(
                        'p',
                        null,
                        '新交办有结果时，发起助理会用当前模型回复，额外消耗额度。忙时等下一轮，答复会保留在聊天记录中。',
                      ),
                      h(
                        'label',
                        null,
                        '合并等待时间',
                        h(
                          'select',
                          {
                            'aria-label': '合并等待时间',
                            value: value.reportDelay ?? 15,
                            onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                              change({ reportDelay: Number(e.target.value) }),
                          },
                          ...[0, 5, 15, 30, 60, 120, 300].map((n) =>
                            h('option', { key: n, value: n }, n ? n + ' 秒' : '立即汇报'),
                          ),
                        ),
                      ),
                      h('p', null, '等待期间的结果一起汇报。失败或需要你处理时不等待。'),
                    )
                  : value.reportMode === 'digest'
                    ? h(
                        Fragment,
                        null,
                        h(
                          'label',
                          null,
                          '汇报日期',
                          h(
                            'select',
                            {
                              'aria-label': '汇报日期',
                              value: digest.day ?? '',
                              onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                                change({
                                  digest: {
                                    ...digest,
                                    day: e.target.value === '' ? undefined : Number(e.target.value),
                                  },
                                }),
                            },
                            h('option', { value: '' }, '每天'),
                            ...Array.from('日一二三四五六').map((day, i) =>
                              h('option', { key: i, value: i }, '每周' + day),
                            ),
                          ),
                        ),
                        h(
                          'label',
                          null,
                          '汇报时间',
                          h('input', {
                            type: 'time',
                            required: true,
                            'aria-label': '汇报时间',
                            value: digest.time,
                            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                              change({ digest: { ...digest, time: e.target.value } }),
                          }),
                        ),
                        h(
                          'p',
                          null,
                          '按 DSH 主机时间汇总新交办的普通结果。异常先报。由发起助理用当前模型回复，消耗额度。没有新结果时跳过。',
                        ),
                      )
                    : value.reportMode === 'board'
                      ? h('p', null, '仅在任务看板查看结果。')
                      : h(
                          Fragment,
                          null,
                          h(
                            'label',
                            null,
                            h('input', {
                              type: 'checkbox',
                              checked: !!value.autoSummary,
                              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                                change({ autoSummary: e.target.checked }),
                            }),
                            '卡片附带 AI 总结',
                          ),
                          h(
                            'p',
                            null,
                            '原始回执始终保留。开启后将每项可读任务的标题和结果摘要交给默认模型，额外消耗额度。',
                          ),
                        ),
              ),
              h(
                'div',
                { className: 'gw-block gw-project-fields' },
                h('h3', null, '主动巡查'),
                h(
                  'label',
                  null,
                  h('input', {
                    type: 'checkbox',
                    checked: !!patrol,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                      change({ patrol: e.target.checked ? patrolDefaults : undefined }),
                  }),
                  '启用主动巡查',
                ),
                h(
                  'p',
                  null,
                  '检查允许阅读的工作区，包括日常聊天。将候选事项的短摘录交给 DSH 默认模型合并判断，使用模型额度。关闭会移除巡查记录。',
                ),
                patrol &&
                  h(
                    Fragment,
                    null,
                    h(
                      'div',
                      { className: 'gw-patrol-grid' },
                      h(
                        'label',
                        null,
                        '巡查汇总时间',
                        h('input', {
                          type: 'time',
                          value: patrol.time,
                          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                            change({ patrol: { ...patrol, time: e.target.value } }),
                        }),
                      ),
                      ...(
                        [
                          ['everyDays', '汇总间隔（天）'],
                          ['staleDays', '停滞天数'],
                          ['forgottenDays', '计划搁置天数'],
                          ['dueHours', '临期提前小时数'],
                          ['repeatDays', '重复提醒间隔（天）'],
                        ] as const
                      ).map(([key, label]) =>
                        h(
                          'label',
                          { key },
                          label,
                          h('input', {
                            type: 'number',
                            min: 1,
                            max: key === 'dueHours' ? 720 : 365,
                            value: patrol[key] || '',
                            onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                              change({ patrol: { ...patrol, [key]: Number(e.target.value) } }),
                          }),
                        ),
                      ),
                    ),
                    h(
                      'p',
                      null,
                      '按主机时间汇总。临期、异常和受阻会优先提醒，沿用免打扰设置。模糊意愿仅列为建议，不会创建任务。',
                    ),
                    h(
                      'label',
                      null,
                      h('input', {
                        type: 'checkbox',
                        checked: patrol.nudge,
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                          change({ patrol: { ...patrol, nudge: e.target.checked } }),
                      }),
                      '重复操作时自动催一次汇报',
                    ),
                    h('p', null, '仅无限制模式中仍在运行的助理交办，需管理权限。不会自动恢复或重发任务。'),
                    h(
                      'details',
                      null,
                      h('summary', null, '排除工作区 · ' + patrol.exclude.length),
                      ...snap.workspaces
                        .filter((w) => value.workspaces.some((g) => g.id === w.id && g.read))
                        .map((w) =>
                          h(
                            'label',
                            { key: w.id },
                            h('input', {
                              type: 'checkbox',
                              checked: patrol.exclude.includes(w.id),
                              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                                change({
                                  patrol: {
                                    ...patrol,
                                    exclude: e.target.checked
                                      ? [...patrol.exclude, w.id]
                                      : patrol.exclude.filter((id) => id !== w.id),
                                  },
                                }),
                            }),
                            '排除 ' + w.name,
                          ),
                        ),
                    ),
                  ),
              ),
              h(
                'div',
                { className: 'gw-block gw-project-fields' },
                h('h3', null, '免打扰'),
                h(
                  'label',
                  null,
                  h('input', {
                    type: 'checkbox',
                    checked: !!quiet,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                      change({
                        quietHours: e.target.checked
                          ? { start: '22:00', end: '07:30', failures: true, decisions: true }
                          : undefined,
                      }),
                  }),
                  '启用免打扰',
                ),
                quiet &&
                  h(
                    Fragment,
                    null,
                    ...(['start', 'end'] as const).map((key, i) =>
                      h(
                        'label',
                        { key },
                        i ? '免打扰结束' : '免打扰开始',
                        h('input', {
                          type: 'time',
                          required: true,
                          value: quiet[key],
                          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                            change({ quietHours: { ...quiet, [key]: e.target.value } }),
                        }),
                      ),
                    ),
                    ...(['failures', 'decisions'] as const).map((key, i) =>
                      h(
                        'label',
                        { key },
                        h('input', {
                          type: 'checkbox',
                          checked: quiet[key],
                          onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                            change({ quietHours: { ...quiet, [key]: e.target.checked } }),
                        }),
                        i ? '需要我处理时仍提醒' : '执行失败时仍提醒',
                      ),
                    ),
                  ),
                h(
                  'p',
                  null,
                  '按 DSH 主机时间延后主动汇报，支持跨午夜。结束后合并汇报未读结果。看板、卡片和首页简报照常更新。',
                ),
              ),
              h(
                'div',
                { className: 'gw-block gw-project-fields' },
                h('h3', null, 'AI 简报'),
                h(
                  'select',
                  {
                    'aria-label': '简报频率',
                    value: frequency.mode,
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                      change({ briefing: { ...frequency, mode: e.target.value as typeof frequency.mode } }),
                  },
                  h('option', { value: 'manual' }, '仅手动'),
                  h('option', { value: 'changes' }, '任务变化后合并更新'),
                  h('option', { value: 'daily' }, '每天'),
                  h('option', { value: 'weekly' }, '每周'),
                ),
                frequency.mode === 'weekly' &&
                  h(
                    'select',
                    {
                      'aria-label': '简报星期',
                      value: frequency.day,
                      onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                        change({ briefing: { ...frequency, day: Number(e.target.value) } }),
                    },
                    ...Array.from('日一二三四五六').map((d, i) =>
                      h('option', { key: i, value: i }, '星期' + d),
                    ),
                  ),
                ['daily', 'weekly'].includes(frequency.mode) &&
                  h('input', {
                    type: 'time',
                    required: true,
                    'aria-label': '简报时间',
                    value: frequency.time,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                      change({ briefing: { ...frequency, time: e.target.value } }),
                  }),
                h(
                  'p',
                  null,
                  '使用 DSH 默认模型和额度，仅发送已允许阅读的最近 24 项可见任务的标题、状态和进展摘要。按主机时间每分钟检查，内容未变时跳过自动生成。',
                ),
              ),
              h(
                'div',
                { className: 'gw-block gw-groups' },
                h(
                  'div',
                  { className: 'gw-row' },
                  h('h3', null, '项目分组'),
                  button(
                    '添加分组',
                    () => change({ groups: [...groups, { name: '', members: [] }] }),
                    'gw-link',
                  ),
                ),
                h('p', null, '可跨工作区组合会话。分组不改变原有权限，保存时移除失效或已关闭权限的成员。'),
                ...groups.map((g, i) => {
                  const update = (patch: Partial<typeof g>) =>
                    change({ groups: groups.map((row, n) => (n === i ? { ...row, ...patch } : row)) })
                  function member(m: Member, name: string) {
                    const matches = (p: Member) =>
                      p.workspaceId === m.workspaceId && p.sessionId === m.sessionId
                    const checked = g.members.some(matches)
                    return h(
                      'label',
                      { key: m.sessionId || m.workspaceId },
                      h('input', {
                        type: 'checkbox',
                        checked,
                        onChange: () =>
                          update({
                            members: checked ? g.members.filter((p) => !matches(p)) : [...g.members, m],
                          }),
                      }),
                      name,
                    )
                  }
                  return h(
                    'article',
                    { key: i },
                    h(
                      'div',
                      { className: 'gw-row' },
                      h('input', {
                        'aria-label': '分组名称',
                        required: true,
                        maxLength: 60,
                        value: g.name,
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                          update({ name: e.target.value }),
                      }),
                      button(
                        '移除分组',
                        () => change({ groups: groups.filter((_, n) => n !== i) }),
                        'gw-link gw-danger',
                      ),
                    ),
                    ...grants
                      .filter((w) => value.workspaces.some((p) => p.id === w.id))
                      .map((w) =>
                        h(
                          'div',
                          { key: w.id },
                          member({ workspaceId: w.id }, w.name + ' · 全部会话'),
                          h(
                            'details',
                            null,
                            h('summary', null, '单独选择会话'),
                            ...snap.sessions
                              .filter((s) => s.workspaceId === w.id && !s.assistant)
                              .map((s) =>
                                member(
                                  { workspaceId: w.id, sessionId: s.id },
                                  s.title + ' · ' + s.id.slice(-6),
                                ),
                              ),
                          ),
                        ),
                      ),
                  )
                }),
              ),
              h(
                'div',
                { className: 'gw-block' },
                h('h3', null, '定时任务'),
                h(
                  'label',
                  null,
                  '每日默认时刻（DSH 主机时间）',
                  h('input', {
                    type: 'time',
                    value: value.scheduleTime ?? '',
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                      change({ scheduleTime: e.target.value || undefined }),
                  }),
                ),
                h('p', null, '仅用于明确要求每天执行、未指定时刻的新计划。留空时先询问。已有计划不变。'),
                h(
                  'label',
                  null,
                  h('input', {
                    type: 'checkbox',
                    checked: !!value.scheduleMemory,
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                      change({ scheduleMemory: e.target.checked }),
                  }),
                  '允许助理创建的定时任务查询记忆',
                ),
                h(
                  'p',
                  null,
                  '仅限允许管理的工作区。执行模型可按需读取个人确认事实和本工作区或本会话的交接摘要。关闭后停止新查询，已有对话记录保留。',
                ),
              ),
              h(
                'div',
                { className: 'gw-block' },
                h('h3', null, '任务看板'),
                h(
                  'select',
                  {
                    'aria-label': '完成任务自动隐藏',
                    value: value.autoHide ?? 'hour',
                    onChange: (e: React.ChangeEvent<HTMLSelectElement>) =>
                      change({ autoHide: e.target.value as Settings['autoHide'] }),
                  },
                  h('option', { value: 'now' }, '完成后立即隐藏'),
                  h('option', { value: 'hour' }, '完成 1 小时后隐藏'),
                  h('option', { value: 'day' }, '完成 24 小时后隐藏'),
                  h('option', { value: 'never' }, '完成后保留在看板'),
                ),
                h(
                  'p',
                  null,
                  '点「已读」会收起已交付的结果。计时仅适用于未读的完成任务。失败、等待审批和无法归属的任务继续显示。',
                ),
              ),
              h(
                'div',
                { className: 'gw-block' },
                h('h3', null, '工作区权限'),
                h(
                  'p',
                  null,
                  '阅读会把对话内容提供给当前模型。交办可发消息、新建普通会话，可能使用目标的工具和模型额度。',
                ),
                grants.length === 0 && h('p', null, '暂无工作区。请先在 DSH 创建工作区。'),
                ...grants.map((w) => {
                  const grant = value.workspaces.find((x) => x.id === w.id)
                  const level = !grant ? 'none' : !grant.read ? 'legacy' : grant.deliver ? 'manage' : 'read'
                  const description =
                    level === 'legacy'
                      ? grant?.deliver
                        ? '可看状态和交办，不能读历史对话'
                        : '仅看会话标题、忙闲和更新时间'
                      : permissions[level][1]
                  return h(
                    'label',
                    { key: w.id, className: 'gw-row gw-grant' },
                    h(
                      'span',
                      { title: w.id },
                      w.name,
                      grants.some((other) => other.id !== w.id && other.name === w.name) &&
                        h('small', null, w.id.slice(-8)),
                      h('small', { id: 'gw-grant-' + w.id }, description),
                    ),
                    h(
                      'select',
                      {
                        'aria-label': w.name + '权限',
                        'aria-describedby': 'gw-grant-' + w.id,
                        value: level,
                        onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                          const workspaces = value.workspaces.filter((x) => x.id !== w.id)
                          if (e.target.value !== 'none')
                            workspaces.push({
                              id: w.id,
                              deliver: e.target.value === 'manage',
                              read: true,
                            })
                          change({ workspaces })
                        },
                      },
                      level === 'legacy' &&
                        h('option', { value: 'legacy', hidden: true, disabled: true }, '沿用旧授权'),
                      ...Object.entries(permissions).map(([value, [label]]) =>
                        h('option', { key: value, value }, label),
                      ),
                    ),
                  )
                }),
              ),
              (edit || fresh) &&
                h(
                  'div',
                  { className: 'gw-save' },
                  revokedPlans.length > 0 &&
                    h(
                      'label',
                      null,
                      h('input', {
                        type: 'checkbox',
                        checked: keepSchedules,
                        onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                          setKeepSchedules(e.target.checked),
                      }),
                      '撤权后保留 ' + revokedPlans.length + ' 个助理计划运行（默认暂停，手动计划不变）',
                    ),
                  snap.drafts.length > 0 &&
                    h('p', null, '保存会保留仍有管理权限且目标有效的消息和交办草稿。其他草稿会失效。'),
                  h(
                    'div',
                    { className: 'gw-actions' },
                    edit &&
                      button('放弃更改', () => {
                        setEdit(undefined)
                        setKeepSchedules(false)
                        void refresh()
                      }),
                    h('button', { type: 'submit', className: 'gw-primary', disabled: pending }, '保存设置'),
                  ),
                ),
            ),
          ),
        )
      }
      return h(
        'div',
        {
          ref: container,
          className: 'gw-assist' + (embedded ? ' gw-embedded' : monitor ? ' gw-monitor' : ''),
          'aria-label': monitor ? '助理监视栏' : undefined,
        },
        h('style', null, css),
        h(
          'div',
          { className: chatting ? 'gw-page gw-chatting' : 'gw-page' },
          h(
            'div',
            { className: 'gw-head' },
            !monitor &&
              h(
                'div',
                { className: 'gw-row' },
                h('h2', null, '私人助理'),
                !embedded && composer && homeId && tab === '首页'
                  ? h(
                      'div',
                      { className: 'gw-row gw-chat-actions' },
                      button(
                        chatting ? '收起对话' : '展开对话',
                        () => {
                          setWatching(false)
                          setChatId(chatting ? '' : homeId)
                        },
                        'gw-primary',
                      ),
                      button('打开主会话', () => enter(homeId), 'gw-link', icon('M5 19L19 5M6 5h13v13', 14)),
                    )
                  : !embedded &&
                      data &&
                      button(
                        main ? (tab === '首页' ? '打开主会话' : '返回主会话') : '新建助理会话',
                        main ? () => enter(main.id) : start,
                        'gw-primary',
                        icon(
                          main
                            ? tab === '首页'
                              ? 'M5 19L19 5M6 5h13v13'
                              : 'M10 5l-7 7 7 7M3 12h18'
                            : 'M4 5h16v12H9l-5 4V5Zm4 5h8',
                          16,
                        ),
                      ),
              ),
            h(
              'div',
              { className: 'gw-row gw-nav' },
              !embedded &&
                tabs.map((name) =>
                  h(
                    'button',
                    {
                      key: name,
                      type: 'button',
                      disabled: pending,
                      onClick: () => selectTab(name),
                      'aria-current': name === tab ? 'page' : undefined,
                      className: name === tab ? 'gw-selected' : '',
                    },
                    !monitor &&
                      name === '设置' &&
                      icon(
                        'M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
                        16,
                      ),
                    monitor && name === '首页' ? '概览' : name,
                  ),
                ),
              !embedded && !monitor && edit && h('small', null, '尚未保存'),
              monitor
                ? h(
                    'div',
                    { className: 'gw-panel-actions' },
                    (!edit || !settingsTab) &&
                      h(
                        'button',
                        {
                          type: 'button',
                          title: '刷新',
                          'aria-label': '刷新',
                          disabled: pending,
                          onClick: overview ? () => activity('') : refresh,
                        },
                        icon('M20 10a8 8 0 1 0-1 7M20 4v6h-6', 16),
                      ),
                    h(
                      'button',
                      {
                        type: 'button',
                        title: '打开工作台',
                        'aria-label': '打开工作台',
                        onClick: () => {
                          monitor.close?.()
                          showPage({ ...position(), scroll: undefined })
                        },
                      },
                      icon(
                        'M14 4h6v6M20 4L9 15M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
                        16,
                      ),
                    ),
                    monitor.close &&
                      h(
                        'button',
                        { type: 'button', title: '关闭', 'aria-label': '关闭', onClick: monitor.close },
                        icon('M6 6L18 18M6 18L18 6', 16),
                      ),
                  )
                : (!edit || !settingsTab) &&
                    button('刷新', refresh, 'gw-refresh', icon('M20 10a8 8 0 1 0-1 7M20 4v6h-6', 15)),
            ),
          ),
          h(
            'div',
            { ref: feedback },
            error && h('div', { role: 'alert', className: 'gw-alert' }, error),
            h(
              'div',
              { role: 'status' },
              pending ? '正在更新…' : !data && !earlyMain && reading ? '正在读取…' : notice,
            ),
          ),
          overview && monitor
            ? h(MonitorOverview, { ...monitor, viewTask, inspect })
            : !data && earlyMain && tab === '首页'
              ? h(
                  'div',
                  { className: 'gw-home' },
                  h(Composer, {
                    key: earlyMain,
                    id: earlyMain,
                    host,
                    text: '有什么想交给我？',
                    chatting,
                    setChatId,
                  }),
                )
              : data &&
                (tab === '首页'
                  ? home(data)
                  : settingsTab
                    ? settings(data)
                    : projectsTab
                      ? projects(data)
                      : board(data)),
        ),
      )
    }

    const right = ctx.sidebarRight
    const wide = window.matchMedia('(min-width: 960px)')
    type Destination = PageLocation | 'chat'
    let destination: Destination | undefined
    let navigate: ((location: Destination) => void) | undefined
    function showPage(location: Destination) {
      if (navigate) return navigate(location)
      destination = location
      ctx.layout.selectPanel(pkg)
    }

    // Only visits made through an assistant card own a return path. No browser-wide history.
    let trip: { target: string; from: PageLocation } | undefined
    function visit(target: string, from: PageLocation) {
      trip = { target, from }
      open(target)
    }
    ctx.effect(() =>
      right.mounted.subscribe(() => {
        if (trip && right.mounted.getSnapshot() !== trip.target) trip = undefined
      }),
    )
    let main = ''
    let intent: { id: string; drawer: boolean } | undefined
    let returnToMonitor: PageLocation | undefined
    const listeners = new Set<() => void>()
    function subscribe(fn: () => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    }
    function updateMain(id: string) {
      if (main === id) return
      main = id
      feed = undefined
      listeners.forEach((fn) => fn())
    }
    function enter(id: string) {
      updateMain(id)
      intent = { id, drawer: false }
      open(id)
    }
    // DSH's list phases stay ready after the first load. Subscribe to the
    // actual binding so late entries and unarchives also restore the input.
    function subscribeMain(fn: () => void) {
      const offSessions = ctx.sessions.list.subscribe(fn)
      const offSpaces = ctx.workspaces.list.subscribe(fn)
      return () => {
        offSessions()
        offSpaces()
      }
    }
    function mainStatus(id: string) {
      const list = ctx.sessions.list.getSnapshot()
      const reg = ctx.workspaces.list.getSnapshot()
      if (list.phase !== 'ready' || reg.phase !== 'ready') return 'loading'
      if (reg.archivedSessionIds.includes(id)) return 'archived'
      if (!reg.items.some((w: { sessionIds: string[] }) => w.sessionIds.includes(id))) return 'unlisted'
      const agent = list.byId[id]?.projectionValues?.agentPreset
      if (agent === undefined) return 'unlisted'
      return agent === preset ? 'ready' : 'mismatch'
    }
    // Keep DSH's draft writer and composer mounted. Only switch the transcript filter.
    function HomeView({ renderSlot }: any) {
      const home = useContext(HomeContext)
      return renderSlot('conversation.session', { view: home?.chatting ? 'chat' : pkg + '-brief' })
    }
    function HomeInput({ renderFactorySlot }: any) {
      return renderFactorySlot(
        'conversation.content',
        { variant: 'embedded', phase: 'active', hero: false, onWorkspaceSelected: () => {} },
        { slots: { views: HomeView } },
      )
    }
    const HomeContext = createContext<{ text: string; chatting: boolean } | null>(null)
    function Placeholder() {
      const home = useContext(HomeContext)
      return h('span', { role: 'img', 'aria-label': '给私人助理发消息' }, home?.text || '给私人助理发消息')
    }
    function Composer({
      id,
      host,
      text,
      chatting,
      setChatId,
    }: {
      id: string
      host: PageProps
      text: string
      chatting: boolean
      setChatId: (id: string) => void
    }) {
      const [ref, setRef] = useState<any>()
      const [error, setError] = useState('')
      const status = useSyncExternalStore(subscribeMain, () => mainStatus(id))
      const [retry, setRetry] = useState(0)
      const [attachments, setAttachments] = useState(false)
      useEffect(() => {
        let live = true
        setError('')
        if (status !== 'ready') {
          // The owner lookup can complete ahead of the client catalog. Pull
          // once on a mismatch. Never bind to the currently selected session.
          if (status === 'unlisted') {
            ctx.sessions.refresh().then(
              () => {
                if (live && mainStatus(id) === 'unlisted') setError('主会话信息未同步。')
              },
              (e: Error) => {
                if (live) setError(e.message)
              },
            )
          }
          return () => {
            live = false
          }
        }
        const r = ctx.sessions.retain(id, { source: 'gwAssistant', facets: { conversation: true } })
        const session = r.binding.session
        const state = ctx.conversation.input.for(r.binding.ctx).state
        // An external turn can make a session busy but has no local acceptance echo.
        let before: Set<string> | undefined
        const sync = () => {
          if (!live) return
          const input = state.getSnapshot()
          const snap = session.getSnapshot()
          setAttachments(input.attachmentIds.length > 0)
          if (input.phase === 'sending' && !before) {
            before = new Set(snap.pendingSubmissions.map((p: { requestId: string }) => p.requestId))
          }
          if (!before || input.phase !== 'plain') return
          const received = snap.pendingSubmissions.some(
            (p: { requestId: string }) => !before!.has(p.requestId),
          )
          before = undefined
          if (received && !input.draft && !input.attachmentIds.length && !snap.promptError) setChatId(id)
        }
        const off = [session.subscribe(sync), state.subscribe(sync)]
        setAttachments(state.getSnapshot().attachmentIds.length > 0)
        r.ready.then(
          () => {
            if (live) setRef(r)
          },
          (e: Error) => {
            if (live) setError(e.message)
          },
        )
        return () => {
          live = false
          off.forEach((f) => f())
          r.release()
          setRef(undefined)
        }
      }, [id, status, retry, setChatId])
      if (status === 'archived' || status === 'mismatch')
        return h(
          'p',
          { role: 'alert' },
          status === 'archived'
            ? '主会话已归档，请取消归档或重新选择'
            : '主会话已更换预设，请重新选择助理会话',
        )
      if (error)
        return h(
          'div',
          { role: 'alert' },
          error,
          h(
            'button',
            { type: 'button', className: 'gw-link', onClick: () => setRetry((n) => n + 1) },
            '重新同步',
          ),
        )
      if (status !== 'ready' || !ref) return h('p', null, '正在连接主会话…')
      return h(
        HomeContext.Provider,
        { value: { chatting, text: chatting || attachments ? '' : text } },
        h(
          'div',
          { className: 'gw-compose' },
          h(host.SessionProvider, { session: ref }, host.renderSlot!('gw.assistant.composer', {})),
        ),
      )
    }
    ctx.slots.inject('conversation.input.placeholder', () =>
      ctx.slots.register(
        {
          name: 'conversation.input.placeholder',
          select: ({ sessionId }: { sessionId: string }) =>
            sessionId === main && ctx.layout.panelInfo.getSnapshot().activePanelId === pkg ? true : null,
        },
        Placeholder,
      ),
    )
    function Entry(props: PageProps) {
      const [{ initial, visit }, setRoute] = useState(() => ({ initial: destination, visit: 0 }))
      useEffect(() => {
        destination = undefined
        navigate = (initial) => setRoute((prev) => ({ initial, visit: prev.visit + 1 }))
        return () => {
          navigate = undefined
        }
      }, [])
      return initial === 'chat' ? h(ChatEntry, props) : h(Page, { ...props, key: visit, initial })
    }
    function ChatEntry(props: PageProps) {
      const [id, setId] = useState<string>()
      const [fallback, setFallback] = useState(false)
      const status = useSyncExternalStore(subscribeMain, () => (id ? mainStatus(id) : 'loading'))
      useEffect(() => {
        let live = true
        remote.home({}).then(
          (res: any) => {
            if (!live) return
            if (res.ok && res.value) {
              updateMain(res.value)
              setId(res.value)
            } else setFallback(true)
          },
          () => {
            if (live) setFallback(true)
          },
        )
        return () => {
          live = false
        }
      }, [])
      useEffect(() => {
        if (!id || status === 'loading' || fallback) return
        if (status !== 'ready') return setFallback(true)
        open(id)
      }, [id, status, fallback])
      if (!fallback) return h('p', { role: 'status' }, '正在打开主会话…')
      return h(Page, props)
    }
    // One subscription for the app shell. Other conversations only need a count until opened.
    let feed: Feed | undefined
    let failure = ''
    const useFeed = () => useSyncExternalStore(subscribe, () => feed ?? failure)
    type TaskState = { status: string; answered?: boolean; live?: { alert: boolean } }
    const inProgress = (t: TaskState) =>
      !needsAction(t) && ['pending', 'running', 'delivered'].includes(t.status)
    const needsAction = (t: TaskState) =>
      !!t.live?.alert || t.status === 'blocked' || (t.status === 'review' && !t.answered)
    // Keep the native activity on the same authorization, expiry and update stream as the monitor.
    const panelId = 'gw-assistant-tasks'
    const panelStates: Record<Feed['tasks'][number]['status'], SessionPanelActivityItem['status']> = {
      pending: 'waiting',
      delivered: 'waiting',
      running: 'running',
      blocked: 'attention',
      failed: 'failed',
      review: 'attention',
      partial: 'attention',
      completed: 'done',
      closed: 'done',
      cancelled: 'canceled',
    }
    ctx.inject(
      ['sessionPanelActivities'],
      (scope: { sessionPanelActivities: SessionPanelActivities; effect: (fn: () => () => void) => void }) => {
        scope.effect(() =>
          scope.sessionPanelActivities.register({
            id: panelId,
            order: 260,
            showOnIsland: false,
            title: () => '助理交办',
            observe: (sessionId) => {
              let previous: Feed | undefined
              let items: SessionPanelActivityItem[] = []
              return {
                subscribe,
                getSnapshot: () => {
                  const next = feed?.callerId === sessionId ? feed : undefined
                  if (previous !== next) {
                    previous = next
                    items =
                      next?.tasks
                        .filter((t) => t.panelTarget)
                        .map((t) => ({
                          id: t.id,
                          status: t.live?.alert ? 'attention' : panelStates[t.status],
                          text: t.title + ' · ' + t.workspace,
                          time: states[t.status],
                          action: { kind: 'expand' },
                          details: {
                            title: t.title,
                            statusText: states[t.status],
                            description: [t.workspace + ' / ' + t.panelTarget, t.summary],
                          },
                        })) ?? []
                  }
                  return items
                },
              }
            },
          }),
        )
      },
    )
    function PanelTask({ itemId }: { itemId: string }) {
      const value = useFeed()
      if (typeof value === 'string' || value.callerId !== right.mounted.getSnapshot()) return null
      const task = value.tasks.find((t) => t.id === itemId && t.panelTarget)
      if (!task) return null
      return h(
        'div',
        { className: 'gw-panel-detail' },
        h('strong', null, task.title),
        h('div', null, task.workspace + ' / ' + task.panelTarget + ' · ' + states[task.status]),
        task.summary !== task.title && h('p', null, task.summary),
        task.live?.activity && h('p', null, task.live.activity),
        task.sessionId !== value.callerId &&
          h('button', { type: 'button', onClick: () => open(task.sessionId) }, '进入会话'),
      )
    }
    const detailSlot = 'conversation.session.panel.activity.item.content'
    ctx.slots.inject(detailSlot, () => ctx.slots.register({ name: detailSlot, key: panelId }, PanelTask))
    type MonitorProps = Pick<PageProps, 'renderFactorySlot'> & { sessionId: string; close?: () => void }
    function FloatingMonitor({ sessionId, renderFactorySlot }: MonitorProps) {
      const mounted = useSyncExternalStore(right.mounted.subscribe, right.mounted.getSnapshot)
      return useContext(HomeContext) || mounted !== sessionId
        ? null
        : h(ChatMonitor, { key: sessionId, sessionId, renderFactorySlot })
    }
    function ChatMonitor({ sessionId, renderFactorySlot }: MonitorProps) {
      const current = useSyncExternalStore(subscribe, () => main)
      const mounted = useSyncExternalStore(right.mounted.subscribe, right.mounted.getSnapshot)
      const desktop = useSyncExternalStore(
        (fn) => {
          wide.addEventListener('change', fn)
          return () => wide.removeEventListener('change', fn)
        },
        () => wide.matches,
      )
      const drawer = useRef<HTMLDialogElement>(null)
      const value = useFeed()
      const assistant = useSyncExternalStore(subscribeMain, () => !main && mainStatus(sessionId) === 'ready')
      const visible = mounted === sessionId
      const active = visible && (!!current || assistant)
      const [expanded, setExpanded] = useState(false)
      const compact = sessionId !== current && !expanded
      useEffect(() => {
        let stopped = false
        remote.home({}).then((res: any) => {
          if (!stopped && res.ok) updateMain(res.value)
        })
        return () => {
          stopped = true
        }
      }, [sessionId])
      useEffect(() => {
        if (!active) return
        if (!desktop && right.isExpanded() && right.active()?.kind === pkg) right.toggleExpanded()
        if (intent?.id === sessionId) {
          const restoreDrawer = intent.drawer
          intent = undefined
          if (desktop && sessionId === main) right.openTab(pkg)
          else if (restoreDrawer) {
            setExpanded(true)
            drawer.current?.showModal()
          }
        }
      }, [active, desktop, sessionId])
      useEffect(() => {
        // An ordinary recipient can still have deliveries when the main binding is cleared.
        if (!visible) return
        let stopped = false,
          loading = false,
          dirty = false
        let timer: number | undefined, expiry: number | undefined
        const changed = () => {
          if (timer === undefined) timer = window.setTimeout(load, 650)
        }
        async function load() {
          timer = undefined
          if (stopped || document.hidden) return
          if (loading) {
            dirty = true
            return
          }
          loading = true
          window.clearTimeout(expiry)
          try {
            const res = await remote.monitor({ compact, callerId: sessionId })
            if (stopped || main !== current) return
            if (!res.ok) throw Error(res.error.message)
            const next: Feed = res.value
            if (next.main !== current) return updateMain(next.main)
            feed = next
            failure = ''
            const deadlines = next.tasks.flatMap((t) => (t.hideAt ? [t.hideAt] : []))
            if (next.reports.length || next.tasks.some((t) => t.live)) deadlines.push(Date.now() + 12000)
            if (deadlines.length)
              expiry = window.setTimeout(changed, Math.max(0, Math.min(...deadlines) - Date.now()))
          } catch (e) {
            if (stopped) return
            feed = undefined
            failure = e instanceof Error ? e.message : String(e)
          } finally {
            loading = false
            if (dirty && !stopped) {
              dirty = false
              changed()
            }
          }
          listeners.forEach((fn) => fn())
        }
        const spaces = ctx.get('workspaces').list
        function onActivity(id: string) {
          if (
            !id ||
            !feed ||
            id === sessionId ||
            feed.tasks.some((t) => t.sessionId === id) ||
            ctx.get('sessions').list.getSnapshot().byId[id]?.projectionValues?.agentPreset === preset ||
            feed.focus.some((p) =>
              p.sessionId
                ? p.sessionId === id
                : spaces
                    .getSnapshot()
                    .items.some(
                      (w: { workspaceId: string; sessionIds: string[] }) =>
                        w.workspaceId === p.workspaceId && w.sessionIds.includes(id),
                    ),
            )
          )
            changed()
        }
        void load()
        const unsubscribe = spaces.subscribe(changed)
        watchers.add(onActivity)
        document.addEventListener('visibilitychange', changed)
        return () => {
          stopped = true
          unsubscribe()
          watchers.delete(onActivity)
          document.removeEventListener('visibilitychange', changed)
          window.clearTimeout(timer)
          window.clearTimeout(expiry)
          feed = undefined
          listeners.forEach((fn) => fn())
        }
      }, [visible, sessionId, current, compact])
      const from = trip?.target === sessionId && mounted === sessionId ? trip.from : undefined
      if (!active && !from) return null
      const waiting = typeof value === 'string' ? 0 : value.drafts + value.tasks.filter(needsAction).length
      const running = typeof value === 'string' ? 0 : value.tasks.filter(inProgress).length
      const count =
        typeof value === 'string'
          ? value
            ? '同步失败'
            : '…'
          : [waiting && waiting + ' 待处理', running && running + ' 进行中'].filter(Boolean).join(' · ') ||
            (value.reports.length
              ? value.reports.length + ' 未读'
              : value.reminders.length
                ? value.reminders.length + ' 提醒'
                : '空闲')
      const useDrawer = !desktop || sessionId !== current
      const label = from ? '返回' + (from.monitorSession ? '监视' : from.tab) : '任务 · ' + count
      const compactLabel = waiting && running ? '待办 ' + waiting + ' · 在办 ' + running : count
      return h(
        Fragment,
        null,
        h('style', null, css),
        h(
          'button',
          {
            type: 'button',
            className: from ? 'gw-return' : 'gw-monitor-trigger',
            style: {
              boxShadow: '0 1px 4px #0001',
              alignSelf: 'center',
              width: 'fit-content',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              margin: 0,
              background: 'var(--dsw-alias-bg-layer-1,#fff)',
              color: 'inherit',
              border: '1px solid var(--dsw-alias-border-l2,#dedfe5)',
              borderRadius: 16,
              lineHeight: '20px',
              whiteSpace: 'nowrap',
              fontSize: 13,
              cursor: 'pointer',
              padding: '3px 9px',
            },
            'aria-label': label,
            onClick: () => {
              if (from) {
                if (from.monitorSession) {
                  returnToMonitor = from
                  intent = { id: from.monitorSession, drawer: true }
                  open(from.monitorSession)
                } else showPage(from)
              } else if (useDrawer) {
                setExpanded(true)
                drawer.current?.showModal()
              } else if (right.isExpanded() && right.active()?.kind === pkg) right.toggleExpanded()
              else right.openTab(pkg)
            },
          },
          from
            ? icon('M10 5l-7 7 7 7M3 12h18', 16)
            : icon('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z', 16),
          !from && !desktop && (waiting || running) ? compactLabel : label,
        ),
        active &&
          useDrawer &&
          h(
            'dialog',
            {
              ref: drawer,
              'aria-label': '助理监视',
              className: 'gw-drawer',
              onClose: () => {
                if (!drawer.current?.open) setExpanded(false)
              },
              onClick: (e: React.MouseEvent) => {
                if (e.target === drawer.current) drawer.current.close()
              },
            },
            expanded && h(Monitor, { sessionId, renderFactorySlot, close: () => drawer.current?.close() }),
          ),
      )
    }
    function Monitor({ sessionId, close, renderFactorySlot }: MonitorProps) {
      const mounted = useSyncExternalStore(right.mounted.subscribe, right.mounted.getSnapshot)
      const current = useSyncExternalStore(subscribe, () => main)
      const initial = returnToMonitor?.monitorSession === sessionId ? returnToMonitor : undefined
      useEffect(() => {
        if (initial && mounted === sessionId && (close || current === sessionId)) returnToMonitor = undefined
      }, [initial, mounted, sessionId, close, current])
      if (mounted !== sessionId) return null
      if (sessionId !== current && !close)
        return current
          ? h('button', { onClick: () => showPage('chat') }, '返回主会话')
          : h('button', { onClick: () => showPage({ tab: '首页' }) }, '打开工作台')
      return h(Page, { key: sessionId, monitor: { sessionId, close }, renderFactorySlot, initial })
    }
    function MonitorOverview({
      sessionId,
      close,
      viewTask,
      inspect,
    }: {
      sessionId: string
      close?: () => void
      viewTask: (id?: string) => void
      inspect: (id: string) => void
    }) {
      const data = useFeed()
      const link = (label: string, onClick: () => void) =>
        h('button', { type: 'button', className: 'gw-link', onClick }, label)
      function content(value: Feed) {
        function tasks(rows: Feed['tasks']) {
          return rows.map((t) =>
            h(
              'article',
              { key: t.id },
              h(
                'div',
                { className: 'gw-row' },
                h('small', null, t.workspace, ' · ', t.sessionId.slice(-6)),
                h('span', { className: 'gw-badge', 'data-status': t.status }, states[t.status]),
              ),
              h(
                'button',
                { type: 'button', className: 'gw-peek', onClick: () => viewTask(t.id) },
                h('strong', null, t.title),
                t.summary !== t.title && h('span', { className: 'gw-peek-summary' }, t.summary),
                h('span', { className: 'gw-more' }, '查看详情', icon('M9 6l6 6-6 6', 13)),
              ),
              h(Controls, { live: t.live }),
              link('进入会话', () => inspect(t.sessionId)),
            ),
          )
        }
        const attention = value.tasks.filter(needsAction)
        const active = value.tasks.filter(inProgress)
        const ended = value.tasks.filter((t) => !needsAction(t) && !inProgress(t))
        return h(
          Fragment,
          null,
          !!value.reminders.length &&
            h(
              'section',
              null,
              h('h3', null, '巡查提醒'),
              ...value.reminders.map((item) => h('p', { key: item.id }, item.type, ' · ', item.summary)),
              link('管理提醒', () => showPage({ tab: '首页' })),
            ),
          (value.drafts > 0 || attention.length > 0) &&
            h(
              'section',
              null,
              h('h3', null, '需要你处理'),
              value.drafts > 0 && link(value.drafts + ' 份草稿待确认', () => viewTask()),
              ...tasks(attention),
            ),
          h(
            'section',
            null,
            h('h3', null, '任务动态'),
            !active.length && !ended.length && h('p', null, '暂无其他任务'),
            ...tasks(active),
            ...tasks(ended),
          ),
          h(
            'section',
            null,
            h('h3', null, '我的关注'),
            !value.focus.length && h('p', null, '在「项目」里关注工作区或普通会话。'),
            ...value.focus.map((p) =>
              h(
                'article',
                { key: p.workspaceId + '/' + (p.sessionId ?? '') },
                h(
                  'div',
                  { className: 'gw-row' },
                  h(
                    'b',
                    null,
                    p.name,
                    p.combined ? ' · 工作区和会话' : p.sessionId ? ' · 会话' : ' · 工作区',
                  ),
                  h(
                    'span',
                    { className: 'gw-badge', 'data-status': p.waiting ? 'blocked' : p.busy ? 'running' : '' },
                    p.waiting
                      ? '等待处理'
                      : p.sessionId
                        ? p.busy
                          ? '运行中'
                          : '空闲'
                        : p.running + '/' + p.total + ' 运行中',
                  ),
                ),
                h('strong', null, p.title || '暂无会话'),
                p.goal && h('p', null, '目标 · ', p.goal),
                p.update && h('p', null, '进展 · ', p.update),
                p.target && link('进入会话', () => inspect(p.target!)),
              ),
            ),
          ),
        )
      }
      return h(
        'div',
        { className: 'gw-overview' },
        main &&
          sessionId !== main &&
          link('主会话', () => {
            close?.()
            open(main)
          }),
        typeof data === 'string' ? h('p', null, data || '正在读取…') : content(data),
      )
    }
    ctx.effect(() => ctx.sidebarRightTabs.register({ id: pkg, kind: pkg, title: () => '助理监视' }))
    const seat = 'sidebar.right.pane.tab'
    ctx.slots.inject(seat, () => ctx.slots.register({ name: seat, key: pkg }, Monitor))
    // Blank sessions hide header utilities and render the hero row instead.
    for (const name of ['conversation.session.header.utilities', 'conversation.hero.options']) {
      ctx.slots.inject(name, () => ctx.slots.register({ name, id: pkg, order: 55 }, FloatingMonitor))
    }
    ctx.slots.inject('main', () =>
      ctx.slots.register(
        {
          name: 'main',
          key: pkg,
          children: { 'gw.assistant.composer': { kind: 'single', scope: 'session' } },
        },
        Entry,
      ),
    )
    ctx.slots.inject('gw.assistant.composer', () =>
      ctx.slots.register({ name: 'gw.assistant.composer' }, HomeInput),
    )
    function entrance() {
      if (location.hash === '#gw-assistant-home') showPage({ tab: '首页', composer: true })
      else if (location.hash === '#gw-assistant') showPage('chat')
      else return
      history.replaceState(history.state, '', location.pathname + location.search)
    }
    ctx.effect(() => {
      window.addEventListener('hashchange', entrance)
      entrance()
      return () => window.removeEventListener('hashchange', entrance)
    })

    for (const name of ['sidebar.panellist', 'settings.section.icon']) {
      ctx.slots.inject(name, () =>
        ctx.slots.register({ name, id: pkg, order: 24, label: () => '私人助理' }, mark),
      )
    }
    ctx.slots.inject('settings.section', () =>
      ctx.slots.register(
        {
          name: 'settings.section',
          id: pkg,
          order: 24,
          label: () => '私人助理',
        },
        ({ renderFactorySlot }: PageProps) => h(Page, { embedded: true, renderFactorySlot }),
      ),
    )
  }
  return {
    inject: [
      'slots',
      'conversation',
      'uiConversation',
      'remote',
      'uiWorkspace',
      'layout',
      'sessions',
      'workspaces',
      'sidebarRight',
      'sidebarRightTabs',
    ],
    apply,
  }
}

;(window as any).__ModuleLoader__.load({ id: pkg, factory })
