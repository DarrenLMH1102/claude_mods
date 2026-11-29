import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import type { Critter, Species } from '../types'

type Host = Parameters<Hook<'turn.start'>>[0]

const PANE = 'pokemon-agents'
const MAIN = 'main'
const TICK_MS = 500
const CELEBRATE_TICKS = 7
const CARD_WIDTH = 22
const MAX_CARDS = 12
const SPRITE_SIZE = 10
const CANVAS_ROWS = 12
const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const SPARKLE = '#fff070'
const SPARKLE_SPOTS = [
  [1, 0],
  [3, 9],
  [6, 0],
  [8, 9],
] as const
const TARGET_FIELDS = [
  'command',
  'file_path',
  'pattern',
  'url',
  'query',
  'description',
  'path',
  'prompt',
] as const
const OTHER_SPECIES: Species[] = ['squirtle', 'jigglypuff', 'eevee']

const critters = atom(
  { plugin: 'pokemon-agents', key: 'critters' } as const,
  [],
  { shape: 'critters-1' },
)
const tick = atom({ plugin: 'pokemon-agents', key: 'tick' } as const, 0, {
  shape: 'tick-1',
})

// Each sprite is 10 x 10 pixels. `o` is the eye (drawn as the body colour
// while blinking), `.` is transparent, every other letter is in the palette.
type Sprite = {
  name: string
  accent: string
  body: string
  palette: Record<string, string>
  rows: string[]
}

const SPRITES: Record<Species, Sprite> = {
  pikachu: {
    name: 'Pikachu',
    accent: '#f8d030',
    body: 'y',
    palette: { y: '#f8d030', k: '#303030', o: '#202020', r: '#e84040' },
    rows: [
      '.k......k.',
      '.y......y.',
      '.yy....yy.',
      '..yyyyyy..',
      '.yyoyyoyy.',
      '.ryyyyyyr.',
      '..yyykyy..',
      '..yyyyyy..',
      '..yyyyyy..',
      '..yy..yy..',
    ],
  },
  eevee: {
    name: 'Eevee',
    accent: '#c08848',
    body: 'b',
    palette: { b: '#b07840', c: '#f8e8b8', o: '#202020' },
    rows: [
      '.b......b.',
      '.bb....bb.',
      '.bb....bb.',
      '..bbbbbb..',
      '.bbobbobb.',
      '.bbbbbbbb.',
      '..bbbbbb..',
      '..bccccb..',
      '..bbbbbb..',
      '..bb..bb..',
    ],
  },
  bulbasaur: {
    name: 'Bulbasaur',
    accent: '#58c0a0',
    body: 't',
    palette: { t: '#58b8a0', d: '#388878', g: '#70c850', o: '#202020' },
    rows: [
      '...gggg...',
      '..gggggg..',
      '..gggggg..',
      '.tttttttt.',
      '.tottttot.',
      '.tttttttt.',
      '..tttttt..',
      '..tttttt..',
      '..tt..tt..',
      '..dd..dd..',
    ],
  },
  charmander: {
    name: 'Charmander',
    accent: '#f08030',
    body: 'a',
    palette: {
      a: '#f08030',
      c: '#f8e0a0',
      r: '#e83820',
      y: '#f8d030',
      o: '#202020',
    },
    rows: [
      '..aaaaaa..',
      '.aaaaaaaa.',
      '.aoaaaaoa.',
      '.aaaaaaaa.',
      '..aaaaaa.y',
      '..acccca.r',
      '..acccca.r',
      '..aaaaaarr',
      '..aaaaaa..',
      '..aa..aa..',
    ],
  },
  psyduck: {
    name: 'Psyduck',
    accent: '#f8d848',
    body: 'y',
    palette: { y: '#f8d848', c: '#f8ecc0', k: '#806820', o: '#202020' },
    rows: [
      '....y.y...',
      '..yyyyyy..',
      '.yyyyyyyy.',
      '.yoyyyyoy.',
      '.yyyyyyyy.',
      '..cccccc..',
      '..ckcckc..',
      '..yyyyyy..',
      '..yyyyyy..',
      '..yy..yy..',
    ],
  },
  squirtle: {
    name: 'Squirtle',
    accent: '#58a8e8',
    body: 'u',
    palette: { u: '#58a8e8', b: '#a06838', c: '#f8e8b0', o: '#202020' },
    rows: [
      '..uuuuuu..',
      '.uuuuuuuu.',
      '.uouuuuou.',
      '.uuuuuuuu.',
      '..uuuuuu..',
      '.bccccccb.',
      '.bccccccb.',
      '..cccccc..',
      '..uu..uu..',
      '..uu..uu..',
    ],
  },
  jigglypuff: {
    name: 'Jigglypuff',
    accent: '#f8a8c8',
    body: 'p',
    palette: { p: '#f8a8c8', c: '#f8e8f0', o: '#206090' },
    rows: [
      '.pp....pp.',
      '.pppppppp.',
      'pppppppppp',
      'ppoppppopp',
      'pppppppppp',
      'ppppccpppp',
      'pppppppppp',
      '.pppppppp.',
      '..pppppp..',
      '..pp..pp..',
    ],
  },
}

type Pixel = string | null
type Run = { text: string; fg?: string; bg?: string }

function hash(text: string): number {
  let sum = 0
  for (const char of text) sum = (sum * 31 + char.charCodeAt(0)) % 9973

  return sum
}

function speciesFor(type: string, id: string): Species {
  if (type === MAIN) return 'pikachu'
  if (type === 'Explore') return 'eevee'
  if (type === 'Plan') return 'bulbasaur'
  if (/^(general-purpose|claude|fork)$/.test(type)) return 'charmander'
  if (/review|verif|skeptic|lint|audit/i.test(type)) return 'psyduck'

  return OTHER_SPECIES[hash(id) % OTHER_SPECIES.length] ?? 'eevee'
}

function shorten(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function targetOf(input: object): string {
  const fields = input as Record<string, unknown>
  for (const field of TARGET_FIELDS) {
    const value = fields[field]
    if (typeof value !== 'string' || value === '') continue

    return field === 'file_path' || field === 'path'
      ? value.split('/').slice(-2).join('/')
      : shorten(value)
  }

  return ''
}

function makeCritter(id: string, type: string, label: string): Critter {
  return {
    id,
    type,
    label: label === '' ? type : label,
    species: speciesFor(type, id),
    status: 'idle',
    tool: '',
    target: '',
    count: 0,
    doneTick: -1,
  }
}

// A loop this list does not know (compaction, memory forks) gets no Pokémon.
async function describe(
  $: Host,
  id: string,
): Promise<Critter | undefined> {
  if (id === MAIN) return makeCritter(MAIN, MAIN, 'Main agent')
  const info = (await $.agent.list()).find(agent => agent.id === id)

  return info && makeCritter(id, info.type, info.description)
}

async function touch(
  $: Host,
  id: string,
  change: (critter: Critter) => Critter,
): Promise<void> {
  const known = (await read($, critters)).some(c => c.id === id)
  const fresh = known ? undefined : await describe($, id)
  await update($, critters, list => {
    if (list.some(c => c.id === id)) {
      return list.map(c => (c.id === id ? change(c) : c))
    }

    return fresh ? [...list, change(fresh)] : list
  })
}

function paint(
  sprite: Sprite,
  offset: number,
  isBlink: boolean,
  sparkleStep: number | null,
): Pixel[][] {
  const grid: Pixel[][] = Array.from({ length: CANVAS_ROWS }, () =>
    Array<Pixel>(SPRITE_SIZE).fill(null),
  )
  sprite.rows.forEach((row, y) => {
    row.split('').forEach((code, x) => {
      const key = code === 'o' && isBlink ? sprite.body : code
      const line = grid[y + offset]
      if (line) line[x] = key === '.' ? null : (sprite.palette[key] ?? null)
    })
  })
  if (sparkleStep !== null) {
    SPARKLE_SPOTS.forEach(([y, x], index) => {
      const line = grid[y]
      if ((index + sparkleStep) % 2 === 0 && line?.[x] === null) {
        line[x] = SPARKLE
      }
    })
  }

  return grid
}

// One terminal cell shows two pixels: the top one as the "▀" colour, the
// bottom one as its background.
function toRuns(grid: Pixel[][]): Run[][] {
  const lines: Run[][] = []
  for (let y = 0; y < grid.length; y += 2) {
    const runs: Run[] = []
    for (let x = 0; x < SPRITE_SIZE; x++) {
      const top = grid[y]?.[x]
      const bottom = grid[y + 1]?.[x]
      let cell: Run = { text: ' ' }
      if (top && bottom) cell = { text: '▀', fg: top, bg: bottom }
      else if (top) cell = { text: '▀', fg: top }
      else if (bottom) cell = { text: '▄', fg: bottom }
      const last = runs[runs.length - 1]
      if (last && last.fg === cell.fg && last.bg === cell.bg && last.text[0] === cell.text) {
        last.text += cell.text
      } else {
        runs.push(cell)
      }
    }
    lines.push(runs)
  }

  return lines
}

function frameOf(critter: Critter, t: number) {
  const phase = t + hash(critter.id)
  if (critter.status === 'working') {
    return { offset: 1 + (phase % 2), isBlink: false, sparkleStep: null }
  }
  if (critter.status === 'done') {
    const since = t - critter.doneTick

    return { offset: since % 2, isBlink: false, sparkleStep: since }
  }
  const isSleeping = critter.type === MAIN

  return {
    offset: 1 + (Math.floor(phase / 4) % 2),
    isBlink: isSleeping || phase % 9 === 0,
    sparkleStep: null,
  }
}

function toolLine(critter: Critter, t: number): string {
  if (critter.status === 'working') {
    const spin = SPINNER[t % SPINNER.length]

    return `${spin} ${critter.tool} ${critter.target}`
  }
  if (critter.status === 'done') return `★ done · ${critter.count} tools`
  if (critter.type === MAIN) return `${'z'.repeat(1 + (t % 3))}Z waiting for you`

  return 'waiting'
}

export const register: Register = on => {
  let timer: { cancel: () => void } | undefined

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'pokemon',
      description: 'Show or hide the Pokémon agents pane',
    })
    await touch($, MAIN, critter => critter)
    timer?.cancel()
    timer = $.clock.every(TICK_MS, async () => {
      const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)
      if (!isOpen) return
      const t = (await read($, tick)) + 1
      await update($, tick, () => t)
      await update($, critters, list =>
        list.filter(c => c.status !== 'done' || t - c.doneTick < CELEBRATE_TICKS),
      )
    })

    return next(e)
  })

  on('command.run', { command: 'pokemon' }, async $ => {
    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)
    if (isOpen) {
      await $.ui.close({ id: PANE })

      return { text: 'Pokémon pane closed.' }
    }
    const opened = await $.ui.open({ id: PANE, title: 'Pokémon team' })

    return {
      text: opened.isPlaced
        ? 'Pokémon pane opened.'
        : 'Pokémon pane is ready and appears once the terminal is wide enough.',
    }
  })

  on('turn.start', async ($, e, next) => {
    await touch($, e.agentId ?? MAIN, critter => ({
      ...critter,
      status: 'working',
      doneTick: -1,
    }))

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const target = targetOf(e)
    await touch($, e.agentId ?? MAIN, critter => ({
      ...critter,
      status: 'working',
      tool: e.tool,
      target,
      count: critter.count + 1,
      doneTick: -1,
    }))

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId) {
      const t = await read($, tick)
      await touch($, e.agentId, critter => ({
        ...critter,
        status: 'done',
        tool: '',
        target: '',
        doneTick: t,
      }))
    } else {
      await touch($, MAIN, critter => ({
        ...critter,
        status: 'idle',
        tool: '',
        target: '',
      }))
    }

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const list = await read($, critters)
    const t = await read($, tick)
    const shown = list.slice(0, MAX_CARDS)
    const hidden = list.length - shown.length
    const working = list.filter(c => c.status === 'working').length

    return (
      <Box flexDirection="column">
        <Text bold>
          Pokémon team · {working} working · {list.length} in the field
        </Text>
        <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
          {shown.map(critter => {
            const sprite = SPRITES[critter.species]
            const frame = frameOf(critter, t)
            const grid = paint(sprite, frame.offset, frame.isBlink, frame.sparkleStep)
            const isWorking = critter.status === 'working'

            return (
              <Box flexDirection="column" alignItems="center" width={CARD_WIDTH} marginTop={1}>
                {toRuns(grid).map(runs => (
                  <Text>
                    {runs.map(run => (
                      <Text color={run.fg} backgroundColor={run.bg}>
                        {run.text}
                      </Text>
                    ))}
                  </Text>
                ))}
                <Text bold color={sprite.accent}>
                  {sprite.name}
                </Text>
                <Text dimColor wrap="truncate-end">
                  {critter.label}
                </Text>
                <Text dimColor={!isWorking} wrap="truncate-end">
                  {toolLine(critter, t)}
                </Text>
              </Box>
            )
          })}
        </Box>
        {hidden > 0 && <Text dimColor>+{hidden} more not shown</Text>}
      </Box>
    )
  })
}
