// Draws both layouts from the data it is handed: no `$` and no state here.
import type { ElementTable, RenderChildren } from 'claude-code'

import type { CheckRun, Prefs, RunningCommand, SectionId, SessionReading, Snapshot } from '../types'
import { bar, elapsed, resetText, shareTone, tokens } from './format'
import type { Theme, Tone } from './themes'

const LIMIT_NAMES: Record<string, string> = { five_hour: '5-hour', seven_day: 'Weekly' }
// Below this many columns the compact layout stacks its two meters.
const TWO_METERS_COLUMNS = 70

export type ViewData = {
  state: Snapshot | null
  check: CheckRun | null
  session: SessionReading | null
  commands: RunningCommand[]
  prefs: Prefs
  theme: Theme
  columns: number
}

export function view({ Box, Text }: Pick<ElementTable<'terminal'>, 'Box' | 'Text'>, data: ViewData) {
  const { state, check, session, commands, prefs, theme, columns } = data
  const { colors, names, marks } = theme
  const isCompact = prefs.layout === 'compact'
  const width = Math.max(24, columns)
  const barWidth = Math.max(6, Math.min(isCompact ? 10 : 20, width - 34))
  const now = session?.readAt ?? 0
  const tone = (one: Tone) => colors[one]
  const ink = colors.text ? { color: colors.text } : {}
  const faint = colors.muted ? { color: colors.muted } : { dimColor: true }
  const ground = colors.background ? { backgroundColor: colors.background } : {}

  const row = (...children: RenderChildren[]) => (
    <Text {...ink} wrap="truncate-end">
      {children}
    </Text>
  )
  const note = (text: string) => row(<Text {...faint}>{text}</Text>)
  const label = (text: string) => <Text {...faint}>{text.padEnd(10)}</Text>
  const meter = (used: number, total: number, color: string) => (
    <Text color={color}>{bar(used, total, barWidth, theme.meter)}</Text>
  )

  const section = (id: SectionId, title: string, body: RenderChildren) => {
    const head = (
      <Text bold color={colors.sections[id]} wrap="truncate-end">
        {theme.heading(title)}
      </Text>
    )

    return isCompact ? (
      <Box flexDirection="column" marginTop={id === 'session' ? 0 : 1}>
        {head}
        {body}
      </Box>
    ) : (
      <Box flexDirection="column" borderStyle={theme.border} borderColor={colors.border} paddingX={1} {...ground}>
        {head}
        {body}
      </Box>
    )
  }

  const contextUsed = session
    ? (session.contextPercent ??
      (session.contextTokens !== null ? (100 * session.contextTokens) / session.contextWindow : null))
    : null
  const contextShown =
    contextUsed === null ? null : theme.context.isRemaining ? Math.max(0, 100 - contextUsed) : contextUsed

  const contextRow = (current: SessionReading) =>
    row(
      label(theme.context.label),
      contextUsed !== null && contextShown !== null && meter(contextShown, 100, tone(shareTone(contextUsed, 100))),
      contextShown !== null ? ` ${Math.round(contextShown)}%` : '',
      current.contextTokens !== null
        ? ` · ${tokens(current.contextTokens)} / ${tokens(current.contextWindow)}${theme.context.isRemaining ? ' used' : ''}`
        : ` · window ${tokens(current.contextWindow)}`,
    )

  const usageRows = (current: SessionReading) =>
    current.limits.length === 0
      ? [row(label('Usage'), <Text {...faint}>no limit reading yet (comes with the next reply)</Text>)]
      : current.limits.map(limit =>
          row(
            label(LIMIT_NAMES[limit.kind] ?? limit.kind),
            meter(limit.percentUsed, 100, tone(shareTone(limit.percentUsed, 100))),
            ` ${Math.round(limit.percentUsed)}%`,
            <Text {...faint}>{` ${resetText(limit.resetsAt, now)}`}</Text>,
          ),
        )

  const sessionBody = session ? (
    <Box flexDirection="column">
      {row(label('Model'), <Text bold>{session.model}</Text>)}
      {contextRow(session)}
      {usageRows(session)}
      {session.costUsd !== null &&
        row(label(theme.cost.label), `${theme.cost.prefix}$${session.costUsd.toFixed(2)}`, <Text {...faint}> this session</Text>)}
    </Box>
  ) : (
    note('Reading the session…')
  )

  const runningBody =
    commands.length === 0 ? (
      note('No shell command running.')
    ) : (
      <Box flexDirection="column">
        {commands.map(one =>
          row(
            <Text color={one.isBackground ? colors.info : colors.warn}>{one.isBackground ? '◷ bg ' : '⟳ fg '}</Text>,
            <Text {...faint}>{elapsed(one.startedAt, Math.max(now, one.startedAt)).padStart(5)} </Text>,
            one.command.replace(/\s+/g, ' '),
          ),
        )}
      </Box>
    )

  const campaignBody = (current: Snapshot) => {
    if (current.error) return row(<Text color={colors.bad}>Refresh failed: {current.error}</Text>)
    const testsAfter = current.tests + (current.plannedTests ?? 0)
    const lines =
      current.budget !== null &&
      current.linesAdded !== null &&
      row(
        label('Lines'),
        meter(current.linesAdded, current.budget, tone(shareTone(current.linesAdded, current.budget))),
        ` ${current.linesAdded} / ${current.budget}`,
      )
    const tests = row(
      label('Tests'),
      current.allowedTests !== null &&
        meter(current.tests, current.allowedTests, tone(shareTone(current.tests, current.allowedTests))),
      ` ${current.tests} / ${current.allowedTests ?? '?'}`,
      current.plannedTests ? (
        <Text color={tone(shareTone(testsAfter, current.allowedTests ?? testsAfter))}>{` → ${testsAfter} planned`}</Text>
      ) : (
        ''
      ),
    )

    return (
      <Box flexDirection="column">
        {isCompact && width >= TWO_METERS_COLUMNS ? (
          <Box flexDirection="row" columnGap={3}>
            {lines}
            {tests}
          </Box>
        ) : (
          <Box flexDirection="column">
            {lines}
            {tests}
          </Box>
        )}
        {row(
          label('check.sh'),
          check ? (
            <Text color={check.isOk ? colors.ok : colors.bad}>
              {check.isOk ? '✓ ' : '✗ '}
              {check.summary} <Text {...faint}>at {check.at}</Text>
            </Text>
          ) : (
            <Text {...faint}>not run in this session</Text>
          ),
        )}
        {row(
          label('Branch'),
          current.branch,
          <Text color={current.changedFiles > 0 ? colors.warn : colors.ok}>
            {current.changedFiles > 0 ? ` ● ${current.changedFiles} changed` : ' ✓ clean'}
          </Text>,
        )}
        {row(label('Commit'), <Text {...faint}>{current.lastCommit}</Text>)}
      </Box>
    )
  }

  const done = state?.tasks.filter(task => task.isDone).length ?? 0
  const tasksBody = (current: Snapshot) => {
    const passed = (current.criteria ?? []).filter(criterion => criterion.isPassed).length

    return (
      <Box flexDirection="column">
        {current.tasks.length === 0 && note('No tasks for this phase in Plan.md.')}
        {current.tasks.map(task =>
          row(
            <Text color={task.isDone ? colors.ok : colors.warn}>{`${task.isDone ? marks.done : marks.todo} `}</Text>,
            <Text bold={!task.isDone} {...(task.isDone ? faint : {})}>
              {task.id}
            </Text>,
            ' ',
            <Text {...(task.isDone ? faint : {})}>{task.task.replace(/`/g, '')}</Text>,
          ),
        )}
        <Text {...ink} wrap="wrap">
          {label(names.criteria)}
          {current.criteria === null ? (
            <Text {...faint}>none in tasks.json yet</Text>
          ) : (
            <Text>
              <Text {...faint}>{`${passed} / ${current.criteria.length} passed  `}</Text>
              {current.criteria.map(criterion => (
                <Text color={criterion.isPassed ? colors.ok : colors.warn}>
                  {criterion.isPassed ? marks.passed : marks.failed}
                  {criterion.id}{' '}
                </Text>
              ))}
            </Text>
          )}
        </Text>
      </Box>
    )
  }

  const fiveHour = session?.limits.find(limit => limit.kind === 'five_hour')
  const summary = [
    contextShown !== null ? `${theme.context.short} ${Math.round(contextShown)}%` : '',
    fiveHour ? `5h ${Math.round(fiveHour.percentUsed)}%` : '',
    session && session.costUsd !== null ? `${theme.cost.prefix}$${session.costUsd.toFixed(2)}` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  const sessionPart = section('session', names.session, sessionBody)
  const runningPart = section(
    'running',
    `${names.running}${commands.length ? ` (${commands.length})` : ''}`,
    runningBody,
  )
  const campaignParts = !state ? (
    note('Reading the campaign files…')
  ) : !state.isCampaign ? (
    note('No Plan.md in this repository.')
  ) : (
    <Box flexDirection="column">
      {section('campaign', theme.campaignTitle(state.phase, state.phaseContent), campaignBody(state))}
      {section('tasks', `${names.tasks} ${done} / ${state.tasks.length} done`, tasksBody(state))}
      {note(`Updated ${state.refreshedAt} · /campaign refreshes`)}
    </Box>
  )

  const frame = isCompact && theme.isCompactFramed
    ? { borderStyle: theme.border, borderColor: colors.border, paddingX: 1, ...ground }
    : {}

  return (
    <Box flexDirection="column" {...frame}>
      {isCompact && summary !== '' && row(<Text bold color={colors.accent}>{summary}</Text>)}
      {sessionPart}
      {runningPart}
      {campaignParts}
    </Box>
  )
}
