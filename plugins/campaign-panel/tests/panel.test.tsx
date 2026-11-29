import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const PANE = {
  plugin: 'campaign-panel',
  component: 'Pane',
  requestId: 'campaign',
  surface: 'terminal',
  props: {
    title: 'Campaign',
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const PLAN = [
  '| 8 | Valve and cylinder catalogs | 1.5 | 70 | 1 |',
  '| T8.1 | Download the data sheets | `artifacts/` | listed |',
  '| T8.2 | Hand-checked tables | `data/catalog/` | checked |',
  '| T8.10 | A late task | x | y |',
].join('\n')

const FILES: Record<string, string> = {
  '/repo/Plan.md': PLAN,
  '/repo/CLAUDE.md': '- **Tests: allowed count 40** (counted as test functions)\n',
  '/repo/tasks.json': JSON.stringify({ phase_8: [{ id: 'C8.1', passed: true }, { id: 'C8.2', passed: false }] }),
  // 3 code lines now against 1 at the merge base: blank and comment-only lines do not count.
  '/repo/src/poc/a.py': 'x = 1\n# why\n\ny = 2\nz = 3\n',
}

// The detail tests read the boxed layout; the saved choice selects it.
const BOXED = { prefs: { theme: 'auto', layout: 'boxed', collapsed: [] } }

const NOW = Date.parse('2026-11-06T14:00:00')

const USAGE: ReturnType<typeof usage> = {
  value: {
    startedAt: NOW - 3600_000,
    context: { tokens: 124_000, window: 200_000, percent: 62 },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 23, resetsAt: '2026-11-06T16:00:00' },
      { kind: 'seven_day', percentUsed: 9, resetsAt: '2026-11-09T09:00:00' },
    ],
    cost: { usd: 3.214 },
  },
}

function git(argv: readonly string[]) {
  const command = argv.slice(1).join(' ')
  if (command === 'rev-parse --show-toplevel') return '/repo\n'
  if (command === 'rev-parse --abbrev-ref HEAD') return 'phase/8-catalogs\n'
  if (command === 'log -1 --oneline') return '8392a6f T8.1: data sheets sorted\n'
  if (command === 'log base123..HEAD --format=%s') return 'T8.10: late task finished\nCampaign 2 plan\n'
  if (command === 'status --porcelain') return ' M Plan.md\n?? notes.txt\n'
  if (command.startsWith('merge-base')) return 'base123\n'
  if (command.startsWith('ls-files')) return 'src/poc/a.py\n'
  if (command.startsWith('ls-tree')) return 'src/poc/a.py\n'
  if (command === 'show base123:src/poc/a.py') return 'x = 1\n'
  return ''
}

function stubRepo(on: Parameters<TestBody>[1], files = FILES, saved: Record<string, unknown> = BOXED, isRepo = true, readUsage = () => USAGE) {
  mock.store(on, saved)
  const shown = { toasts: [] as string[], status: undefined as string | undefined }
  on('ui.toast', (_, e) => {
    shown.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.status', (_, e) => {
    shown.status = e.text
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'campaign' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.usage', () => readUsage())
  on('fs.exists', (_, e) => ({ value: e.path in files }))
  on('fs.read', (_, e) => ({ value: files[e.path] ?? '' }))
  on('process.run', (_, e) => ({
    value: {
      exitCode: isRepo ? 0 : 128,
      stdout: !isRepo ? '' : e.argv[0] === 'git' ? git(e.argv) : 'def test_a\ndef test_b\n',
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }))
  return shown
}

const openPane = ($: Parameters<TestBody>[0], args = '') =>
  $.command.run({
    command: 'campaign',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

test('the session section shows model, context, both usage windows and cost', async ($, on) => {
  stubRepo(on)
  await openPane($)
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /^Model/ }))?.text).toContain('claude-opus-5-5')
  expect((await ui.find({ type: 'Text', text: /^Context/ }))?.text).toContain('62% · 124k / 200k')
  expect((await ui.find({ type: 'Text', text: /^5-hour/ }))?.text).toContain('23% resets 16:00')
  expect((await ui.find({ type: 'Text', text: /^Weekly/ }))?.text).toContain('9% resets Mon 09:00')
  expect((await ui.find({ type: 'Text', text: /^Cost/ }))?.text).toContain('$3.21')
  await ui.unmount()
})

test('the campaign section shows phase, lines, tests and criteria', async ($, on) => {
  stubRepo(on)
  await openPane($)
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /^Phase 8/ }))?.text).toBe('Phase 8 · Valve and cylinder catalogs')
  expect((await ui.find({ type: 'Text', text: /phase\/8-catalogs/ }))?.text).toContain('● 2 changed')
  expect((await ui.find({ type: 'Text', text: /^Lines/ }))?.text).toContain(' 2 / 70')
  expect((await ui.find({ type: 'Text', text: /^Tests/ }))?.text).toContain('2 / 40 → 3 planned')
  expect((await ui.find({ type: 'Text', text: /^Criteria/ }))?.text).toContain('1 / 2 passed  ✓C8.1 ○C8.2')
  await ui.unmount()
})

test('a task is done when a branch commit names it; a T8.10 commit does not mark T8.1', async ($, on) => {
  stubRepo(on)
  await openPane($)
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /^Tasks/ }))?.text).toBe('Tasks 1 / 3 done')
  expect((await ui.find({ type: 'Text', text: /T8\.1 / }))?.text).toBe('▶ T8.1 Download the data sheets ← next')
  expect((await ui.find({ type: 'Text', text: /T8\.2 / }))?.text).toBe('○ T8.2 Hand-checked tables')
  expect((await ui.find({ type: 'Text', text: /T8\.10 / }))?.text).toBe('✓ T8.10 A late task')
  await ui.unmount()
})

test('a background shell stays listed until the turn end no longer reports it', async ($, on) => {
  stubRepo(on)
  on('tool.call', () => ({ result: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'bg1' } }))
  on('classic.Stop', () => ({}))
  await openPane($)
  await $.tool.call({ tool: 'Bash', command: 'uv run langgraph dev', run_in_background: true })
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /langgraph dev/ }))?.text).toContain('◷ bg')
  await ui.unmount()

  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] })
  const after = await $.ui.mount(PANE)
  expect((await after.find({ type: 'Text', text: /No shell command running/ }))?.text).toBe(
    'No shell command running.',
  )
  await after.unmount()
})

test('a check.sh run in Bash is shown with its result', async ($, on) => {
  stubRepo(on)
  on('tool.call', () => ({ result: { stdout: 'check.sh: ok (tests 35/40)', stderr: '', interrupted: false } }))
  await openPane($)
  await $.tool.call({ tool: 'Bash', command: './check.sh' })
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /^check\.sh/ }))?.text).toContain('✓ ok (tests 35/40)')
  await ui.unmount()
})

test('a repository without Plan.md shows its git state', async ($, on) => {
  stubRepo(on, {})
  await openPane($)
  const shown = await texts($)

  expect(shown).toContain('Repository')
  expect(shown).toContain('phase/8-catalogs')
  expect(shown).toContain('● 2 changed')
  expect(shown).not.toContain('Tasks')
})

test('a folder outside git says so', async ($, on) => {
  stubRepo(on, {}, BOXED, false)
  await openPane($)

  expect(await texts($)).toContain('Not a git repository.')
})

const texts = async ($: Parameters<TestBody>[0], bodyColumns = 80) => {
  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns } })
  const found = (await ui.findAll({ type: 'Text' })).map(one => one.text).join('\n')
  await ui.unmount()
  return found
}

for (const layout of ['compact', 'boxed'] as const) {
  for (const columns of [40, 80]) {
    test(`the ${layout} layout shows the key values at ${columns} columns`, async ($, on) => {
      stubRepo(on, FILES, { prefs: { theme: 'auto', layout, collapsed: [] } })
      await openPane($)
      const shown = await texts($, columns)

      for (const value of ['claude-opus-5-5', '62%', 'resets 16:00', 'Mon 09:00', '$3.21', ' 2 / 70', '2 / 40', 'phase/8-catalogs', '8392a6f', 'T8.2', 'C8.1']) {
        expect(shown).toContain(value)
      }
    })

    test(`the stardew theme keeps its names and marks, ${layout} at ${columns} columns`, async ($, on) => {
      stubRepo(on, FILES, { prefs: { theme: 'stardew', layout, collapsed: [] } })
      await openPane($)
      const shown = await texts($, columns)

      for (const value of ['═╡ Farmer ╞═', 'Season: Phase 8', 'Quest Log 1 / 3', 'Chores', 'Hearts', '♥C8.1', '♡C8.2', '★ ', 'g $3.21', 'Energy', ' 38% · 124k / 200k used']) {
        expect(shown).toContain(value)
      }
    })
  }
}

test('other themes keep the plain names', async ($, on) => {
  stubRepo(on)
  await openPane($, 'theme pokemon')
  await openPane($)
  const shown = await texts($)

  expect(shown).toContain('Session')
  expect(shown).not.toContain('Farmer')
})

test('theme and layout commands set, cycle, save and refuse unknown names', async ($, on) => {
  stubRepo(on, FILES, {})

  expect((await openPane($, 'theme stardew')).text).toBe('Theme: stardew.')
  expect((await openPane($, 'theme')).text).toBe('Theme: auto.')
  expect((await openPane($, 'theme')).text).toBe('Theme: tokyo-night.')
  expect((await openPane($, 'layout')).text).toBe('Layout: boxed.')
  expect((await openPane($, 'layout compact')).text).toBe('Layout: compact.')
  expect((await openPane($, 'theme neon')).text).toContain('Unknown theme "neon". Choose: auto, tokyo-night')
  expect((await openPane($, 'colour')).text).toContain('Usage:')
  expect((await openPane($, 'theme')).text).toBe('Theme: catppuccin.')
})

test('a saved value that is not recognised falls back to the defaults', async ($, on) => {
  stubRepo(on, FILES, { prefs: { theme: 'neon', layout: 7 } })

  expect((await openPane($, 'theme')).text).toBe('Theme: tokyo-night.')
  expect((await openPane($, 'layout')).text).toBe('Layout: boxed.')
})

test('a heading button hides its section, saves that, and shows it again', async ($, on) => {
  stubRepo(on)
  await openPane($)
  const ui = await $.ui.mount(PANE)

  await ui.press({ key: 'session' })
  expect(await ui.find({ type: 'Text', text: /^Model/ })).toBeUndefined()
  await openPane($)
  expect(await ui.find({ type: 'Text', text: /^Model/ })).toBeUndefined()

  await ui.press({ key: 'session' })
  expect(await ui.find({ type: 'Text', text: /^Model/ })).toBeDefined()
  await ui.unmount()
})

test('the refresh button reads the repository again', async ($, on) => {
  const files = { ...FILES }
  stubRepo(on, files)
  await openPane($)
  const ui = await $.ui.mount(PANE)

  delete files['/repo/Plan.md']
  await ui.press({ key: 'refresh' })
  expect(await ui.find({ type: 'Text', text: /Repository/ })).toBeDefined()
  await ui.unmount()
})

function usage(
  percent: number,
  rateLimits: { kind: string; percentUsed: number; resetsAt: string }[] = [],
) {
  return {
  value: {
    startedAt: NOW,
    context: { tokens: percent * 2000, window: 200_000, percent },
    rateLimits,
    cost: { usd: percent / 10 },
  },
  }
}

const endTurn = ($: Parameters<TestBody>[0]) => $.classic.Stop({ stop_hook_active: false, background_tasks: [] })

test('a level alert fires once above 80% and re-arms after falling back', async ($, on) => {
  let percent = 50
  const shown = stubRepo(on, FILES, BOXED, true, () => usage(percent))
  on('classic.Stop', () => ({}))

  for (const [next, count] of [[80, 0], [81, 1], [90, 1], [40, 1], [85, 2]] as const) {
    percent = next
    await endTurn($)
    expect(shown.toasts.length).toBe(count)
  }
  expect(shown.toasts[1]).toBe('Context at 85%')
})

test('the line budget alerts past 80%', async ($, on) => {
  const shown = stubRepo(on, { ...FILES, '/repo/Plan.md': PLAN.replace('| 70 |', '| 2 |') })
  await openPane($)
  await openPane($)

  expect(shown.toasts).toEqual(['Lines: 2 of 2 budget'])
})

test('every failed check.sh run alerts; reading the file or passing does not', async ($, on) => {
  let output = 'check.sh: 2 tests failed'
  const shown = stubRepo(on)
  on('tool.call', () => ({ result: { stdout: output, stderr: '', interrupted: false } }))
  await openPane($)

  await $.tool.call({ tool: 'Bash', command: 'cat check.sh' })
  expect(shown.toasts).toEqual([])
  await $.tool.call({ tool: 'Bash', command: './check.sh' })
  await $.tool.call({ tool: 'Bash', command: 'cd /repo && bash scripts/check.sh' })
  expect(shown.toasts.length).toBe(2)
  expect(shown.status).toBe('Phase 8 · check.sh ✗ · 1/3 tasks')

  output = 'check.sh: ok (tests 35/40)'
  await $.tool.call({ tool: 'Bash', command: './check.sh' })
  expect(shown.toasts.length).toBe(2)
  expect(shown.status).toBe('Phase 8 · check.sh ✓ · 1/3 tasks')
})

test('the status line shows git facts without a plan', async ($, on) => {
  const shown = stubRepo(on, {})
  await openPane($)

  expect(shown.status).toBe('phase/8-catalogs · 2 changed')
})

test('the status line clears outside git', async ($, on) => {
  const shown = stubRepo(on, {}, BOXED, false)
  shown.status = 'old'
  await openPane($)

  expect(shown.status).toBeUndefined()
})

test('trend lines appear from two turns and keep the last 30', async ($, on) => {
  let percent = 0
  stubRepo(on, FILES, BOXED, true, () => usage(percent))
  on('classic.Stop', () => ({}))
  await openPane($)

  percent = 0
  await endTurn($)
  expect(await texts($)).not.toContain('Trend')
  percent = 100
  await endTurn($)
  expect(await texts($, 120)).toContain('▁█')
  for (let turn = 0; turn < 35; turn++) await endTurn($)

  const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 120 } })
  expect((await ui.find({ type: 'Text', text: /^Trend/ }))?.text).toBe(`Trend     ${'█'.repeat(30)} ctx`)
  await ui.unmount()
})

test('tips follow the readings: high context and the next task, four at most', async ($, on) => {
  stubRepo(on, { ...FILES, '/repo/check.sh': '' }, BOXED, true, () => usage(90))
  await openPane($)
  const shown = await texts($)

  for (const value of ['/compact · context is 90% full', '! ./check.sh', '/code-review', 'do T8.1, with T8.1 in the commit message']) {
    expect(shown).toContain(value)
  }
  expect(shown).not.toContain('/context')
})

test('a failed check.sh run puts fixing it in the tips', async ($, on) => {
  stubRepo(on)
  on('tool.call', () => ({ result: { stdout: 'check.sh: 2 tests failed', stderr: '', interrupted: false } }))
  await openPane($)
  await $.tool.call({ tool: 'Bash', command: './check.sh' })

  expect(await texts($)).toContain('fix the check.sh failure')
})

test('outside git the tips fall back to general ones, and the section can be hidden', async ($, on) => {
  stubRepo(on, {}, BOXED, false)
  await openPane($)
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /^\/rewind/ })).toBeDefined()
  await ui.press({ key: 'tips' })
  expect(await ui.find({ type: 'Text', text: /^\/rewind/ })).toBeUndefined()
  await ui.unmount()
})
