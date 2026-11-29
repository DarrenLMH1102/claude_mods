// What the user could run next, picked from the panel's readings: no `$` here.
import type { CheckRun, SessionReading, Snapshot } from '../types'

// `run` is what to type at the prompt: a slash command, a `!` shell line or a request.
export type Tip = { run: string; why: string }

const MAX_TIPS = 4
// With fewer tips of its own, the list is topped up from the general ones.
const MIN_TIPS = 2
const HIGH_PERCENT = 80
const LIMIT_KINDS = ['five_hour', 'seven_day']

const GENERAL: Tip[] = [
  { run: '/context', why: 'see what fills the context' },
  { run: '/rewind', why: 'go back to before a wrong turn' },
]

export function pickTips(state: Snapshot | null, check: CheckRun | null, session: SessionReading | null) {
  const tips: Tip[] = []
  const add = (isWanted: boolean, run: string, why: string) => {
    if (isWanted) tips.push({ run, why })
  }

  // Most urgent first: only the first few are shown.
  const context =
    session?.contextPercent ??
    (session && session.contextTokens !== null ? (100 * session.contextTokens) / session.contextWindow : 0)
  add(context > HIGH_PERCENT, '/compact', `context is ${Math.round(context)}% full`)
  add(check?.isOk === false, 'fix the check.sh failure', 'the last run failed')
  const isNearLimit = session?.limits.some(
    limit => LIMIT_KINDS.includes(limit.kind) && limit.percentUsed > HIGH_PERCENT,
  )
  add(isNearLimit === true, '/model', 'usage is high: a lighter model stretches it')

  if (state?.isRepo && !state.error) {
    const { budget, linesAdded, changedFiles } = state
    add(
      budget !== null && linesAdded !== null && linesAdded > (HIGH_PERCENT / 100) * budget,
      '/simplify',
      `lines are at ${linesAdded} of ${budget} budget`,
    )
    add(state.hasCheckScript && changedFiles > 0 && check === null, '! ./check.sh', 'changes not checked yet')
    add(changedFiles > 0, '/code-review', `review ${changedFiles} changed before committing`)

    const nextTask = state.tasks.find(task => !task.isDone)
    if (nextTask) {
      add(true, `do ${nextTask.id}, with ${nextTask.id} in the commit message`, 'the commit marks it done')
    } else {
      const unpassed = (state.criteria ?? []).filter(criterion => !criterion.isPassed).map(one => one.id)
      add(unpassed.length > 0, `verify criteria ${unpassed.join(', ')}`, 'tasks are done, these are not passed')
    }
    add(!state.hasClaudeMd, '/init', 'no CLAUDE.md to guide Claude here')
  }

  return [...tips, ...GENERAL.slice(0, Math.max(0, MIN_TIPS - tips.length))].slice(0, MAX_TIPS)
}
