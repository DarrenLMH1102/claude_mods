import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'pokemon-agents',
  component: 'Pane',
  requestId: 'pokemon-agents',
  props: {
    title: 'Pokémon team',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('the main agent shows as Pikachu with its tool and target', async ($, on) => {
  on('command.register', () => ({ value: { command: 'pokemon' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  on('ui.panes', () => ({ value: [] }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Read', file_path: '/repo/src/graph.py' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Pikachu/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Read src\/graph\.py/ })).toBeDefined()
  await ui.unmount()
})
