// Pure helpers: no `$`, so they can live outside the hooks module.
import type { CheckRun, Criterion, PhaseTask, Snapshot } from '../types'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export const clockTime = (date = new Date()) => date.toTimeString().slice(0, 5)

// Same rule as check.sh: lines that are neither blank nor comment-only.
export function codeLines(text: string) {
  return text.split('\n').filter(line => {
    const stripped = line.trim()
    return stripped !== '' && !stripped.startsWith('#')
  }).length
}

export function readCriteria(tasksText: string, phase: string): Criterion[] | null {
  const criteria = JSON.parse(tasksText)[`phase_${phase}`]
  if (!Array.isArray(criteria)) return null
  return criteria.map(entry => ({ id: String(entry.id), isPassed: entry.passed === true }))
}

// A task counts as done when a commit on the branch names it ("T8.1: ..."); not T8.10 for T8.1.
export function readTasks(plan: string, phase: string, commitSubjects: string): PhaseTask[] {
  const rows = plan.matchAll(new RegExp(`^\\| (T${phase}\\.\\d+) \\| ([^|]*)\\|`, 'gm'))
  // Both groups are part of the pattern, so a match always has them.
  return [...rows].map(([, id = '', task = '']) => ({
    id,
    task: task.trim(),
    isDone: new RegExp(`\\b${id.replace('.', '\\.')}(?!\\d)`).test(commitSubjects),
  }))
}

export function bar(used: number, total: number, width: number, glyphs: { filled: string; empty: string }) {
  const filled = Math.min(width, Math.round((Math.max(0, used) / Math.max(1, total)) * width))
  return glyphs.filled.repeat(filled) + glyphs.empty.repeat(width - filled)
}

export function shareTone(used: number, total: number) {
  if (used > total) return 'bad'
  return used > 0.8 * total ? 'warn' : 'ok'
}

export function tokens(count: number) {
  return count >= 1_000_000 ? `${(count / 1_000_000).toFixed(1)}M` : `${Math.round(count / 1000)}k`
}

export function resetText(resetsAt: string | null, now: number) {
  if (!resetsAt) return ''
  const at = new Date(resetsAt)
  if (Number.isNaN(at.getTime())) return ''
  const isToday = at.getTime() - now < 24 * 3600 * 1000
  return `resets ${isToday ? '' : `${WEEKDAYS[at.getDay()]} `}${clockTime(at)}`
}

export function elapsed(startedAt: number, now: number) {
  const seconds = Math.max(0, Math.round((now - startedAt) / 1000))
  const minutes = Math.floor(seconds / 60)
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`
    : `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}

const ALERT_PERCENT = 80
const BLOCKS = '▁▂▃▄▅▆▇█'

export function sparkline(values: number[], max: number) {
  return values
    .map(value => BLOCKS.charAt(Math.round(Math.min(1, Math.max(0, value / (max || 1))) * (BLOCKS.length - 1))))
    .join('')
}

export type Level = { key: string; percent: number; message: string }

// Which levels to announce: each once as it passes the mark, again only after
// falling back. A level with no reading keeps what it had.
export function levelAlerts(levels: Level[], alerted: string[]) {
  const isHigh = (level: Level) => level.percent > ALERT_PERCENT
  const read = levels.map(level => level.key)

  return {
    messages: levels.filter(level => isHigh(level) && !alerted.includes(level.key)).map(level => level.message),
    alerted: [...alerted.filter(key => !read.includes(key)), ...levels.filter(isHigh).map(level => level.key)],
  }
}

// True when the command runs check.sh, not when it only names it (`cat check.sh`).
export function isCheckCommand(command: string) {
  return /(^|[;&|(]\s*)((ba|z)?sh\s+)?([\w.~-]*\/)*check\.sh(?![\w.])/m.test(command)
}

export function statusText(state: Snapshot | null, check: CheckRun | null) {
  if (!state?.isRepo) return undefined
  if (state.error) return 'campaign: refresh failed'
  const checked = check ? `check.sh ${check.isOk ? '✓' : '✗'}` : ''
  const parts = state.isCampaign
    ? [
        state.phase ? `Phase ${state.phase}` : 'Campaign',
        checked,
        `${state.tasks.filter(task => task.isDone).length}/${state.tasks.length} tasks`,
      ]
    : [state.branch, state.changedFiles > 0 ? `${state.changedFiles} changed` : 'clean', checked]

  return parts.filter(Boolean).join(' · ')
}
