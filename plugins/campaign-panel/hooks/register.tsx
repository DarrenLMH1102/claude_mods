import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CheckRun, Prefs, RateWindow, RunningCommand, SessionReading, Snapshot } from '../types'
import { clockTime, codeLines, readCriteria, readTasks } from './format'
import { readPrefs, runArgs } from './prefs'
import { THEMES } from './themes'
import { view } from './view'

const PANE = 'campaign'
const TITLE = 'Campaign'
// Change a tag when its value's fields change: it declines what an earlier
// version stored, which outlives a reload.
const snapshot = atom({ plugin: 'campaign-panel', key: 'snapshot' } as const, null, { shape: 'snapshot-3' })
const lastCheck = atom({ plugin: 'campaign-panel', key: 'check' } as const, null, { shape: 'check-1' })
const sessionInfo = atom({ plugin: 'campaign-panel', key: 'session' } as const, null, { shape: 'session-1' })
const running = atom({ plugin: 'campaign-panel', key: 'running' } as const, [], { shape: 'running-1' })

const prefs = atom({ plugin: 'campaign-panel', key: 'prefs' } as const, readPrefs(undefined), { shape: 'prefs-1' })

const CHANGING_TOOLS = ['Bash', 'Edit', 'Write', 'NotebookEdit']
const CHECK_OK = /check\.sh: ok \(([^)]*)\)/
const SESSION_EVERY_MS = 5000

let pendingRefresh: { cancel: () => void } | undefined
let sessionTimer: { cancel: () => void } | undefined

async function git($: EngineInterface, root: string, args: string[]) {
  const ran = await $.process.run(['git', ...args], { cwd: root })
  return ran.exitCode === 0 ? ran.stdout.trim() : ''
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

const emptySnapshot = (): Snapshot => ({
  isRepo: false,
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
  if (!root) return emptySnapshot()

  const [branch, lastCommit, status] = await Promise.all([
    git($, root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    git($, root, ['log', '-1', '--oneline']),
    git($, root, ['status', '--porcelain']),
  ])
  const repository: Snapshot = {
    ...emptySnapshot(),
    isRepo: true,
    branch,
    lastCommit,
    changedFiles: status.split('\n').filter(Boolean).length,
  }
  if (!(await $.fs.exists(`${root}/Plan.md`))) return repository

  const [plan, rules, base] = await Promise.all([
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
    ...repository,
    isCampaign: true,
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
      isRepo: true,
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

// The saved choice, copied into state because drawing reads state.
async function loadPrefs($: EngineInterface) {
  const saved = readPrefs(await $.store.get('prefs'))
  await update($, prefs, () => saved)
}

async function savePrefs($: EngineInterface, change: (current: Prefs) => Prefs) {
  await update($, prefs, change)
  await $.store.set('prefs', await read($, prefs))
}

// Refreshes outside the tool call's dispatch, once the burst of edits settles.
function scheduleRefresh($: EngineInterface) {
  pendingRefresh?.cancel()
  // A failed timed refresh is dropped: the next tool call or tick tries again.
  pendingRefresh = $.clock.after(800, () => void refresh($).catch(() => undefined))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'campaign',
      description: 'Show the campaign panel: session, running commands, phase, tasks, check.sh',
      argumentHint: '[theme [name] | layout [compact|boxed]]',
    })
    await loadPrefs($)
    void $.ui.open({ id: PANE, title: TITLE })
    scheduleRefresh($)
    sessionTimer?.cancel()
    sessionTimer = $.clock.every(SESSION_EVERY_MS, () => void refreshSession($).catch(() => undefined))

    return next(e)
  })

  on('command.run', { command: 'campaign' }, async ($, e) => {
    await loadPrefs($)
    await $.ui.open({ id: PANE, title: TITLE })
    if (e.args.trim() !== '') {
      const result = runArgs(await read($, prefs), e.args)
      if (result.prefs) {
        const chosen = result.prefs
        await savePrefs($, () => chosen)
      }

      return { text: result.text }
    }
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
    const { Box, Text, Button } = $.ui.resolve(e)
    const [state, check, session, commands, chosen] = await Promise.all([
      read($, snapshot),
      read($, lastCheck),
      read($, sessionInfo),
      read($, running),
      read($, prefs),
    ])

    return view(
      { Box, Text, Button },
      { state, check, session, commands, prefs: chosen, theme: THEMES[chosen.theme], columns: e.props.bodyColumns },
      {
        toggle: id =>
          savePrefs($, current => ({
            ...current,
            collapsed: current.collapsed.includes(id)
              ? current.collapsed.filter(one => one !== id)
              : [...current.collapsed, id],
          })),
        refresh: () => Promise.all([refresh($), refreshSession($)]),
      },
    )
  })
}
