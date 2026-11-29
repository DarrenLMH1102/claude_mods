// A theme is data: colours, plus the structure the view draws with. The view
// never asks which theme it has.
import type { Layout, SectionId, ThemeName } from '../types'

export type Tone = 'ok' | 'warn' | 'bad'

export type Theme = {
  colors: Record<Tone | 'accent' | 'info' | 'border', string> & {
    sections: Record<SectionId, string>
    // Unset: the terminal's own text colour and background.
    text?: string
    muted?: string
    background?: string
  }
  border: 'round' | 'double'
  // Whether the compact layout keeps one frame around the panel.
  isCompactFramed: boolean
  meter: { filled: string; empty: string }
  heading: (title: string) => string
  names: { session: string; running: string; tasks: string; criteria: string; repository: string; tips: string }
  campaignTitle: (phase: string | null, content: string) => string
  context: { label: string; short: string; isRemaining: boolean }
  cost: { label: string; prefix: string }
  marks: { done: string; next: string; todo: string; passed: string; failed: string }
}

const PLAIN = {
  border: 'round',
  isCompactFramed: false,
  meter: { filled: '▰', empty: '▱' },
  heading: (title: string) => title,
  names: { session: 'Session', running: 'Running', tasks: 'Tasks', criteria: 'Criteria', repository: 'Repository', tips: 'Tips' },
  campaignTitle: (phase: string | null, content: string) =>
    phase ? `Phase ${phase}${content ? ` · ${content}` : ''}` : 'Campaign',
  context: { label: 'Context', short: 'ctx', isRemaining: false },
  cost: { label: 'Cost', prefix: '' },
  marks: { done: '✓', next: '▶', todo: '○', passed: '✓', failed: '○' },
} as const

// A fixed palette: text keeps the terminal's colour.
function palette(accent: string, ok: string, warn: string, bad: string, info: string, border: string): Theme {
  return {
    ...PLAIN,
    colors: {
      accent,
      ok,
      warn,
      bad,
      info,
      border,
      sections: { session: accent, running: info, campaign: ok, tasks: warn, tips: accent },
    },
  }
}

export const THEMES: Record<ThemeName, Theme> = {
  // Claude Code's own colour names, so it follows /theme.
  auto: {
    ...PLAIN,
    colors: {
      accent: 'claude',
      ok: 'success',
      warn: 'warning',
      bad: 'error',
      info: 'suggestion',
      border: 'subtle',
      sections: { session: 'claude', running: 'suggestion', campaign: 'success', tasks: 'warning', tips: 'claude' },
    },
  },
  'tokyo-night': palette('#7aa2f7', '#9ece6a', '#e0af68', '#f7768e', '#7dcfff', '#565f89'),
  catppuccin: palette('#cba6f7', '#a6e3a1', '#f9e2af', '#f38ba8', '#89b4fa', '#6c7086'),
  pokemon: palette('#f8d030', '#78c850', '#f08030', '#e84040', '#58a8e8', '#b8a038'),
  // Inspired by Stardew Valley's menus, in our own characters. It paints its
  // own background, so its contrast does not depend on the terminal's.
  stardew: {
    ...PLAIN,
    colors: {
      accent: '#235a8c',
      ok: '#2f6b1f',
      warn: '#8a5300',
      bad: '#9c2a1c',
      info: '#235a8c',
      border: '#a8531c',
      sections: { session: '#235a8c', running: '#235a8c', campaign: '#235a8c', tasks: '#235a8c', tips: '#235a8c' },
      text: '#4a2511',
      muted: '#6b4423',
      background: '#f2d9a0',
    },
    border: 'double',
    isCompactFramed: true,
    heading: title => `═╡ ${title} ╞═`,
    names: { session: 'Farmer', running: 'Chores', tasks: 'Quest Log', criteria: 'Hearts', repository: 'Farm', tips: 'Tips' },
    campaignTitle: (phase, content) =>
      phase ? `Season: Phase ${phase}${content ? ` · ${content}` : ''}` : 'Season',
    context: { label: 'Energy', short: 'energy', isRemaining: true },
    cost: { label: 'Gold', prefix: 'g ' },
    marks: { done: '★', next: '!', todo: '·', passed: '♥', failed: '♡' },
  },
}

export const THEME_NAMES = Object.keys(THEMES) as ThemeName[]
export const LAYOUTS: Layout[] = ['compact', 'boxed']
