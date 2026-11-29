import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { CheckRun, Criterion, PhaseTask, RateWindow, RunningCommand, SessionReading, Snapshot } from '../types'

const PANE = 'campaign'
const TITLE = 'Campaign'
// Change a tag when its value's fields change: it declines what an earlier
// version stored, which outlives a reload.
const snapshot = atom({ plugin: 'campaign-panel', key: 'snapshot' } as const, null, { shape: 'snapshot-2' })
const lastCheck = atom({ plugin: 'campaign-panel', key: 'check' } as const, null, { shape: 'check-1' })
const sessionInfo = atom({ plugin: 'campaign-panel', key: 'session' } as const, null, { shape: 'session-1' })
const running = atom({ plugin: 'campaign-panel', key: 'running' } as const, [], { shape: 'running-1' })

const CHANGING_TOOLS = ['Bash', 'Edit', 'Write', 'NotebookEdit']
const CHECK_OK = /check\.sh: ok \(([^)]*)\)/
const SESSION_EVERY_MS = 5000
const LIMIT_NAMES: Record<string, string> = { five_hour: '5-hour', seven_day: 'Weekly' }
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

let pendingRefresh: { cancel: () => void } | undefined
let sessionTimer: { cancel: () => void } | undefined

const clockTime = (date = new Date()) => date.toTimeString().slice(0, 5)

async function git($: EngineInterface, root: string, args: string[]) {
  const ran = await $.process.run(['git', ...args], { cwd: root })
  return ran.exitCode === 0 ? ran.stdout.trim() : ''
}

// Same rule as check.sh: lines that are neither blank nor comment-only.
function codeLines(text: string) {
  return text.split('\n').filter(line => {
    const stripped = line.trim()
    return stripped !== '' && !stripped.startsWith('#')
  }).length
}

async function sumCodeLines(files: string[], readFile: (file: string) => Promise<string>) {
  const counts = await Promise.all(
    files.filter(file => file.endsWith('.py')).map(async file => codeLines(await readFile(file))),
  )
  return counts.reduce((total, count) => total + count, 0)
}

async function mergeBase($: EngineInterface, root: string) {
  return (
    (await git($, root, ['merge-base', 'HEAD', 'origin/main'])) ||
    (await git($, root, ['merge-base', 'HEAD', 'main']))
  )
}

// Lines added in src/ since the merge base with main, as check.sh measures the budget.
async function linesAdded($: EngineInterface, root: string, base: string) {
  const filesNow = (await git($, root, ['ls-files', 'src', '--cached', '--others', '--exclude-standard']))
    .split('\n')
    .filter(Boolean)
  const filesBase = (await git($, root, ['ls-tree', '-r', '--name-only', base, 'src'])).split('\n').filter(Boolean)
  const now = await sumCodeLines(filesNow, async file =>
    (await $.fs.exists(`${root}/${file}`)) ? $.fs.read(`${root}/${file}`) : '',
  )
  const before = await sumCodeLines(filesBase, file => git($, root, ['show', `${base}:${file}`]))
  return now - before
}

async function countTests($: EngineInterface, root: string) {
  const ran = await $.process.run(['grep', '-rhE', '^\\s*(async )?def test_', '--include=*.py', 'tests'], {
    cwd: root,
  })
  return ran.stdout.split('\n').filter(Boolean).length
}

function readCriteria(tasksText: string, phase: string): Criterion[] | null {
  const criteria = JSON.parse(tasksText)[`phase_${phase}`]
  if (!Array.isArray(criteria)) return null
  return criteria.map(entry => ({ id: String(entry.id), isPassed: entry.passed === true }))
}

// A task counts as done when a commit on the branch names it ("T8.1: ..."); not T8.10 for T8.1.
function readTasks(plan: string, phase: string, commitSubjects: string): PhaseTask[] {
  const rows = plan.matchAll(new RegExp(`^\\| (T${phase}\\.\\d+) \\| ([^|]*)\\|`, 'gm'))
  // Both groups are part of the pattern, so a match always has them.
  return [...rows].map(([, id = '', task = '']) => ({
    id,
    task: task.trim(),
    isDone: new RegExp(`\\b${id.replace('.', '\\.')}(?!\\d)`).test(commitSubjects),
  }))
}

const emptySnapshot = (): Snapshot => ({
  isCampaign: false,
  branch: '',
  lastCommit: '',
  changedFiles: 0,
  phase: null,
  phaseContent: '',
  budget: null,
  plannedTests: null,
  linesAdded: null,
  tests: 0,
  allowedTests: null,
  criteria: null,
  tasks: [],
  refreshedAt: clockTime(),
  error: null,
})

async function takeSnapshot($: EngineInterface): Promise<Snapshot> {
  const root = await git($, await $.session.cwd(), ['rev-parse', '--show-toplevel'])
  if (!root || !(await $.fs.exists(`${root}/Plan.md`))) return emptySnapshot()

  const [branch, lastCommit, status, plan, rules, base] = await Promise.all([
    git($, root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    git($, root, ['log', '-1', '--oneline']),
    git($, root, ['status', '--porcelain']),
    $.fs.read(`${root}/Plan.md`),
    $.fs.read(`${root}/CLAUDE.md`),
    mergeBase($, root),
  ])
  const phase = /^phase\/(\d+)-/.exec(branch)?.[1] ?? null
  // Plan.md section 2: | Phase | Content | Days | Code lines (budget) | New tests (max) |
  const row = phase ? new RegExp(`^\\| ${phase} \\| ([^|]*)\\|[^|]*\\| (\\d+) \\| (\\d+) \\|`, 'm').exec(plan) : null
  const allowed = /allowed count (\d+)/.exec(rules)?.[1]
  const hasTasks = await $.fs.exists(`${root}/tasks.json`)
  const subjects = base ? await git($, root, ['log', `${base}..HEAD`, '--format=%s']) : ''

  return {
    ...emptySnapshot(),
    isCampaign: true,
    branch,
    lastCommit,
    changedFiles: status.split('\n').filter(Boolean).length,
    phase,
    phaseContent: row?.[1]?.trim() ?? '',
    budget: row ? Number(row[2]) : null,
    plannedTests: row ? Number(row[3]) : null,
    linesAdded: phase && base ? await linesAdded($, root, base) : null,
    tests: await countTests($, root),
    allowedTests: allowed ? Number(allowed) : null,
    criteria: phase && hasTasks ? readCriteria(await $.fs.read(`${root}/tasks.json`), phase) : null,
    tasks: phase ? readTasks(plan, phase, subjects) : [],
  }
}

async function refresh($: EngineInterface) {
  const next = await takeSnapshot($).catch(
    (error: unknown): Snapshot => ({
      ...emptySnapshot(),
      isCampaign: true,
      error: error instanceof Error ? error.message : String(error),
    }),
  )
  await update($, snapshot, () => next)
}

async function refreshSession($: EngineInterface) {
  const [model, usage] = await Promise.all([$.session.model(), $.session.usage()])
  const limits: RateWindow[] = usage.rateLimits.map(limit => ({
    kind: limit.kind,
    percentUsed: limit.percentUsed,
    resetsAt: limit.resetsAt ?? null,
  }))
  const info: SessionReading = {
    model,
    contextTokens: usage.context.tokens ?? null,
    contextWindow: usage.context.window,
    contextPercent: usage.context.percent ?? null,
    limits,
    costUsd: usage.cost?.usd ?? null,
    readAt: await $.clock.now(),
  }
  await update($, sessionInfo, () => info)
}

// Refreshes outside the tool call's dispatch, once the burst of edits settles.
function scheduleRefresh($: EngineInterface) {
  pendingRefresh?.cancel()
  // A failed timed refresh is dropped: the next tool call or tick tries again.
  pendingRefresh = $.clock.after(800, () => void refresh($).catch(() => undefined))
}

function bar(used: number, total: number, width: number) {
  const filled = Math.min(width, Math.round((Math.max(0, used) / Math.max(1, total)) * width))
  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

function shareColor(used: number, total: number) {
  if (used > total) return 'error'
  return used > 0.8 * total ? 'warning' : 'success'
}

function tokens(count: number) {
  return count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : `${Math.round(count / 1000)}k`
}

function resetText(resetsAt: string | null, now: number) {
  if (!resetsAt) return ''
  const at = new Date(resetsAt)
  if (Number.isNaN(at.getTime())) return ''
  const isToday = at.getTime() - now < 24 * 3600 * 1000
  return `resets ${isToday ? '' : `${WEEKDAYS[at.getDay()]} `}${clockTime(at)}`
}

function elapsed(startedAt: number, now: number) {
  const seconds = Math.max(0, Math.round((now - startedAt) / 1000))
  const minutes = Math.floor(seconds / 60)
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`
    : `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'campaign',
      description: 'Show the campaign panel: session, running commands, phase, tasks, check.sh',
    })
    void $.ui.open({ id: PANE, title: TITLE })
    scheduleRefresh($)
    sessionTimer?.cancel()
    sessionTimer = $.clock.every(SESSION_EVERY_MS, () => void refreshSession($).catch(() => undefined))

    return next(e)
  })

  on('command.run', { command: 'campaign' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    await Promise.all([refresh($), refreshSession($)])

    return { text: 'Campaign panel opened and refreshed.' }
  })

  on('tool.call', async ($, e, next) => {
    if (e.tool !== 'Bash') {
      const ran = await next(e)
      if (CHANGING_TOOLS.includes(e.tool)) scheduleRefresh($)
      return ran
    }

    const command: RunningCommand = {
      id: e.tool_use_id,
      command: e.command,
      startedAt: await $.clock.now(),
      isBackground: e.run_in_background === true,
    }
    if (!command.isBackground) await update($, running, list => [...list, command])
    const ran = await next(e)
    const backgroundId = (ran.result as { backgroundTaskId?: string } | undefined)?.backgroundTaskId
    await update($, running, list => {
      const others = list.filter(one => one.id !== command.id)
      return backgroundId ? [...others, { ...command, id: backgroundId }] : others
    })

    if (ran.deny === undefined && /check\.sh|git commit/.test(e.command)) {
      const passed = CHECK_OK.exec(JSON.stringify(ran.result ?? ''))
      const run: CheckRun | null = passed
        ? { summary: `ok (${passed[1]})`, isOk: true, at: clockTime() }
        : /check\.sh/.test(e.command)
          ? { summary: 'failed, see the command output', isOk: false, at: clockTime() }
          : null
      if (run) await update($, lastCheck, () => run)
    }
    scheduleRefresh($)

    return ran
  }).catch(($, e, next) => next(e))

  // At each turn's end the engine lists the background work still in flight: the
  // authoritative list of background shells (a finished one drops out here).
  on('classic.Stop', async ($, e, next) => {
    const shells = (e.background_tasks ?? []).filter(task => task.type === 'shell')
    const now = await $.clock.now()
    await update($, running, list => [
      ...list.filter(one => !one.isBackground),
      ...shells.map(task => ({
        id: task.id,
        command: task.command ?? task.description,
        startedAt: list.find(one => one.id === task.id)?.startedAt ?? now,
        isBackground: true,
      })),
    ])
    await refreshSession($)

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const [state, check, session, commands] = await Promise.all([
      read($, snapshot),
      read($, lastCheck),
      read($, sessionInfo),
      read($, running),
    ])
    const width = Math.max(24, e.props.bodyColumns)
    const barWidth = Math.max(6, Math.min(24, width - 34))
    const now = session?.readAt ?? 0

    const label = (text: string) => <Text dimColor>{text.padEnd(10)}</Text>
    const meter = (used: number, total: number, colorTotal = total) => (
      <Text color={shareColor(used, colorTotal)}>{bar(used, total, barWidth)}</Text>
    )
    const section = (title: string, body: RenderChildren) => (
      <Box flexDirection="column" borderStyle="round" borderColor="subtle" paddingX={1}>
        <Text bold color="claude" wrap="truncate-end">
          {title}
        </Text>
        {body}
      </Box>
    )

    const sessionPart = section(
      'Session',
      session ? (
        <Box flexDirection="column">
          <Text wrap="truncate-end">
            {label('Model')}
            <Text bold>{session.model}</Text>
          </Text>
          {(() => {
            const percent =
              session.contextPercent ??
              (session.contextTokens !== null ? (100 * session.contextTokens) / session.contextWindow : null)
            return (
              <Text wrap="truncate-end">
                {label('Context')}
                {percent !== null && meter(percent, 100)}
                {percent !== null ? ` ${Math.round(percent)}%` : ''}
                {session.contextTokens !== null
                  ? ` · ${tokens(session.contextTokens)} / ${tokens(session.contextWindow)}`
                  : ` · window ${tokens(session.contextWindow)}`}
              </Text>
            )
          })()}
          {session.limits.length === 0 && (
            <Text wrap="truncate-end">
              {label('Usage')}
              <Text dimColor>no limit reading yet (comes with the next reply)</Text>
            </Text>
          )}
          {session.limits.map(limit => (
            <Text wrap="truncate-end">
              {label(LIMIT_NAMES[limit.kind] ?? limit.kind)}
              {meter(limit.percentUsed, 100)}
              {` ${Math.round(limit.percentUsed)}%`}
              <Text dimColor>{` ${resetText(limit.resetsAt, now)}`}</Text>
            </Text>
          ))}
          {session.costUsd !== null && (
            <Text wrap="truncate-end">
              {label('Cost')}
              {`$${session.costUsd.toFixed(2)}`}
              <Text dimColor> this session</Text>
            </Text>
          )}
        </Box>
      ) : (
        <Text dimColor>Reading the session…</Text>
      ),
    )

    const runningPart = section(
      `Running${commands.length ? ` (${commands.length})` : ''}`,
      commands.length === 0 ? (
        <Text dimColor>No shell command running.</Text>
      ) : (
        <Box flexDirection="column">
          {commands.map(one => (
            <Text wrap="truncate-end">
              <Text color={one.isBackground ? 'suggestion' : 'warning'}>{one.isBackground ? '◷ bg ' : '⟳ fg '}</Text>
              <Text dimColor>{elapsed(one.startedAt, Math.max(now, one.startedAt)).padStart(5)} </Text>
              {one.command.replace(/\s+/g, ' ')}
            </Text>
          ))}
        </Box>
      ),
    )

    if (!state) return <Box flexDirection="column">{sessionPart}{runningPart}<Text dimColor>Reading the campaign files…</Text></Box>
    if (!state.isCampaign) return <Box flexDirection="column">{sessionPart}{runningPart}<Text dimColor>No Plan.md in this repository.</Text></Box>

    const testsAfter = state.tests + (state.plannedTests ?? 0)
    const campaignPart = section(
      state.phase ? `Phase ${state.phase}${state.phaseContent ? ` · ${state.phaseContent}` : ''}` : 'Campaign',
      state.error ? (
        <Text color="error">Refresh failed: {state.error}</Text>
      ) : (
        <Box flexDirection="column">
          <Text wrap="truncate-end">
            {label('Branch')}
            {state.branch}
            <Text color={state.changedFiles > 0 ? 'warning' : 'success'}>
              {state.changedFiles > 0 ? ` ● ${state.changedFiles} changed` : ' ✓ clean'}
            </Text>
          </Text>
          <Text wrap="truncate-end">
            {label('Commit')}
            <Text dimColor>{state.lastCommit}</Text>
          </Text>
          {state.budget !== null && state.linesAdded !== null && (
            <Text wrap="truncate-end">
              {label('Lines')}
              {meter(state.linesAdded, state.budget)}
              {` ${state.linesAdded} / ${state.budget}`}
            </Text>
          )}
          <Text wrap="truncate-end">
            {label('Tests')}
            {state.allowedTests !== null && meter(state.tests, state.allowedTests, state.allowedTests)}
            {` ${state.tests} / ${state.allowedTests ?? '?'}`}
            {state.plannedTests ? (
              <Text color={shareColor(testsAfter, state.allowedTests ?? testsAfter)}>{` → ${testsAfter} planned`}</Text>
            ) : (
              ''
            )}
          </Text>
          <Text wrap="truncate-end">
            {label('check.sh')}
            {check ? (
              <Text color={check.isOk ? 'success' : 'error'}>
                {check.isOk ? '✓ ' : '✗ '}
                {check.summary} <Text dimColor>at {check.at}</Text>
              </Text>
            ) : (
              <Text dimColor>not run in this session</Text>
            )}
          </Text>
        </Box>
      ),
    )

    const done = state.tasks.filter(task => task.isDone).length
    const passed = (state.criteria ?? []).filter(criterion => criterion.isPassed).length
    const tasksPart = section(
      `Tasks ${done} / ${state.tasks.length} done`,
      <Box flexDirection="column">
        {state.tasks.length === 0 && <Text dimColor>No tasks for this phase in Plan.md.</Text>}
        {state.tasks.map(task => (
          <Text wrap="truncate-end">
            <Text color={task.isDone ? 'success' : 'warning'}>{task.isDone ? '✓ ' : '○ '}</Text>
            <Text bold={!task.isDone} dimColor={task.isDone}>
              {task.id}
            </Text>{' '}
            <Text dimColor={task.isDone}>{task.task.replace(/`/g, '')}</Text>
          </Text>
        ))}
        <Text wrap="wrap">
          {label('Criteria')}
          {state.criteria === null ? (
            <Text dimColor>none in tasks.json yet</Text>
          ) : (
            <Text>
              <Text dimColor>{`${passed} / ${state.criteria.length} passed  `}</Text>
              {state.criteria.map(criterion => (
                <Text color={criterion.isPassed ? 'success' : 'warning'}>
                  {criterion.isPassed ? '✓' : '○'}
                  {criterion.id}{' '}
                </Text>
              ))}
            </Text>
          )}
        </Text>
      </Box>,
    )

    return (
      <Box flexDirection="column">
        {sessionPart}
        {runningPart}
        {campaignPart}
        {tasksPart}
        <Text dimColor wrap="truncate-end">
          {' '}Updated {state.refreshedAt} · /campaign refreshes
        </Text>
      </Box>
    )
  })
}
