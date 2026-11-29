// Draws both layouts from the data it is handed: no `$` and no state here.
import type { ElementTable, RenderChildren } from 'claude-code'

import type { CheckRun, Prefs, Reading, RunningCommand, SectionId, SessionReading, Snapshot } from '../types'
import { bar, elapsed, resetText, shareTone, sparkline, tokens } from './format'
import type { Theme, Tone } from './themes'
import { pickTips } from './tips'

const LIMIT_NAMES: Record<string, string> = { five_hour: '5-hour', seven_day: 'Weekly' }
// Below this many columns the compact layout stacks its two meters.
const TWO_METERS_COLUMNS = 70

export type ViewData = {
  state: Snapshot | null
  check: CheckRun | null
  session: SessionReading | null
  commands: RunningCommand[]
  readings: Reading[]
  prefs: Prefs
  theme: Theme
  columns: number
}

export type ViewActions = {
  toggle: (id: SectionId) => Promise<unknown>
  refresh: () => Promise<unknown>
}

export function view(
  { Box, Text, Button }: Pick<ElementTable<'terminal'>, 'Box' | 'Text' | 'Button'>,
  data: ViewData,
  actions: ViewActions,
) {
  const { state, check, session, commands, readings, prefs, theme, columns } = data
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

  // The heading is the section's button: its number hides or shows the body.
  const section = (id: SectionId, hotkey: string, title: string, content: RenderChildren) => {
    const isHidden = prefs.collapsed.includes(id)
    const body = isHidden ? null : content
    const head = (
      <Button key={id} plain hotkey={hotkey} onPress={() => actions.toggle(id)}>
        <Text bold color={colors.sections[id]}>
          {`${theme.heading(title)}${isHidden ? ' ▸' : ''}`}
        </Text>
      </Button>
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

  // Trend lines, once there are two readings. Context follows the theme's
  // direction on a 0-100 scale; cost is scaled to its highest reading.
  const trendRows = () => {
    const room = Math.max(8, width - 28)
    const contexts = readings
      .flatMap(one => (one.contextPercent === null ? [] : [one.contextPercent]))
      .map(used => (theme.context.isRemaining ? 100 - used : used))
      .slice(-room)
    const costs = readings.flatMap(one => (one.costUsd === null ? [] : [one.costUsd])).slice(-room)

    return [
      { name: theme.context.short, values: contexts, max: 100 },
      { name: theme.cost.label.toLowerCase(), values: costs, max: Math.max(...costs) },
    ]
      .filter(trend => trend.values.length >= 2)
      .map((trend, index) =>
        row(
          label(index === 0 ? 'Trend' : ''),
          <Text color={colors.info}>{sparkline(trend.values, trend.max)}</Text>,
          <Text {...faint}>{` ${trend.name}`}</Text>,
        ),
      )
  }

  const sessionBody = session ? (
    <Box flexDirection="column">
      {row(label('Model'), <Text bold>{session.model}</Text>)}
      {contextRow(session)}
      {usageRows(session)}
      {trendRows()}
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

  const checkRow = () =>
    row(
      label('check.sh'),
      check ? (
        <Text color={check.isOk ? colors.ok : colors.bad}>
          {check.isOk ? '✓ ' : '✗ '}
          {check.summary} <Text {...faint}>at {check.at}</Text>
        </Text>
      ) : (
        <Text {...faint}>not run in this session</Text>
      ),
    )

  const gitRows = (current: Snapshot) => [
    row(
      label('Branch'),
      current.branch,
      <Text color={current.changedFiles > 0 ? colors.warn : colors.ok}>
        {current.changedFiles > 0 ? ` ● ${current.changedFiles} changed` : ' ✓ clean'}
      </Text>,
    ),
    row(label('Commit'), <Text {...faint}>{current.lastCommit}</Text>),
  ]

  const repositoryBody = (current: Snapshot) =>
    current.error ? (
      row(<Text color={colors.bad}>Refresh failed: {current.error}</Text>)
    ) : (
      <Box flexDirection="column">
        {gitRows(current)}
        {check && checkRow()}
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
        {checkRow()}
        {gitRows(current)}
      </Box>
    )
  }

  const done = state?.tasks.filter(task => task.isDone).length ?? 0
  const tasksBody = (current: Snapshot) => {
    const passed = (current.criteria ?? []).filter(criterion => criterion.isPassed).length

    const nextTask = current.tasks.find(task => !task.isDone)

    return (
      <Box flexDirection="column">
        {current.tasks.length === 0 && note('No tasks for this phase in Plan.md.')}
        {current.tasks.length > 0 &&
          row(label('Progress'), meter(done, current.tasks.length, colors.ok), ` ${done} / ${current.tasks.length}`)}
        {current.tasks.map(task =>
          row(
            <Text color={task.isDone ? colors.ok : task === nextTask ? colors.accent : colors.warn}>
              {`${task.isDone ? marks.done : task === nextTask ? marks.next : marks.todo} `}
            </Text>,
            <Text bold={!task.isDone} {...(task.isDone ? faint : {})}>
              {task.id}
            </Text>,
            ' ',
            <Text {...(task.isDone ? faint : {})}>{task.task.replace(/`/g, '')}</Text>,
            task === nextTask && <Text color={colors.accent}> ← next</Text>,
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

  const sessionPart = section('session', '1', names.session, sessionBody)
  const runningPart = section(
    'running',
    '2',
    `${names.running}${commands.length ? ` (${commands.length})` : ''}`,
    runningBody,
  )
  const campaignParts = !state ? (
    note('Reading the repository…')
  ) : !state.isRepo ? (
    note('Not a git repository.')
  ) : !state.isCampaign ? (
    section('campaign', '3', names.repository, repositoryBody(state))
  ) : (
    <Box flexDirection="column">
      {section('campaign', '3', theme.campaignTitle(state.phase, state.phaseContent), campaignBody(state))}
      {section('tasks', '4', `${names.tasks} ${done} / ${state.tasks.length} done`, tasksBody(state))}
    </Box>
  )
  // Each tip wraps, so a long request can be read in full.
  const tipsBody = (
    <Box flexDirection="column">
      {pickTips(state, check, session).map(tip => (
        <Text {...ink} wrap="wrap">
          <Text bold color={colors.accent}>
            {tip.run}
          </Text>
          <Text {...faint}>{` · ${tip.why}`}</Text>
        </Text>
      ))}
    </Box>
  )
  const tipsPart = section('tips', '5', names.tips, tipsBody)
  const footer = (
    <Box flexDirection="row" columnGap={1}>
      <Button key="refresh" plain hotkey="r" onPress={() => actions.refresh()}>
        <Text {...faint}>refresh</Text>
      </Button>
      {state && <Text {...faint}>· updated {state.refreshedAt}</Text>}
    </Box>
  )

  const frame =
    isCompact && theme.isCompactFramed
      ? { borderStyle: theme.border, borderColor: colors.border, paddingX: 1 }
      : {}

  return (
    <Box flexDirection="column" {...frame} {...ground}>
      {isCompact && summary !== '' && row(<Text bold color={colors.accent}>{summary}</Text>)}
      {sessionPart}
      {runningPart}
      {campaignParts}
      {tipsPart}
      {footer}
    </Box>
  )
}
