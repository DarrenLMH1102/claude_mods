// The saved choices: reading them safely, and what `/campaign <args>` changes.
import type { Prefs, SectionId } from '../types'
import { LAYOUTS, THEME_NAMES } from './themes'

const SECTIONS: SectionId[] = ['session', 'running', 'campaign', 'tasks', 'tips']

// A saved value may come from another version: keep only what is recognised.
export function readPrefs(saved: unknown): Prefs {
  const fields = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<string, unknown>
  const collapsed = Array.isArray(fields.collapsed) ? fields.collapsed : []

  return {
    theme: THEME_NAMES.find(name => name === fields.theme) ?? 'auto',
    layout: LAYOUTS.find(name => name === fields.layout) ?? 'compact',
    collapsed: SECTIONS.filter(id => collapsed.includes(id)),
  }
}

// The name asked for, or with none the one after the current one.
function pick<T extends string>(all: T[], current: T, asked: string | undefined) {
  return asked === undefined ? all[(all.indexOf(current) + 1) % all.length] : all.find(name => name === asked)
}

export function runArgs(current: Prefs, args: string): { prefs?: Prefs; text: string } {
  const [kind, asked] = args.trim().toLowerCase().split(/\s+/)
  if (kind === 'theme') {
    const theme = pick(THEME_NAMES, current.theme, asked)

    return theme
      ? { prefs: { ...current, theme }, text: `Theme: ${theme}.` }
      : { text: `Unknown theme "${asked}". Choose: ${THEME_NAMES.join(', ')}.` }
  }
  if (kind === 'layout') {
    const layout = pick(LAYOUTS, current.layout, asked)

    return layout
      ? { prefs: { ...current, layout }, text: `Layout: ${layout}.` }
      : { text: `Unknown layout "${asked}". Choose: ${LAYOUTS.join(', ')}.` }
  }

  return { text: 'Usage: /campaign [theme [name] | layout [compact|boxed]]' }
}
