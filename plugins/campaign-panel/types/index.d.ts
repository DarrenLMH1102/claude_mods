export type Criterion = { id: string; isPassed: boolean }

export type PhaseTask = { id: string; task: string; isDone: boolean }

export type Snapshot = {
  isRepo: boolean
  isCampaign: boolean
  branch: string
  lastCommit: string
  changedFiles: number
  phase: string | null
  phaseContent: string
  budget: number | null
  plannedTests: number | null
  linesAdded: number | null
  tests: number
  allowedTests: number | null
  criteria: Criterion[] | null
  tasks: PhaseTask[]
  hasCheckScript: boolean
  hasClaudeMd: boolean
  refreshedAt: string
  error: string | null
}

export type CheckRun = { summary: string; isOk: boolean; at: string }

export type RateWindow = { kind: string; percentUsed: number; resetsAt: string | null }

// Not `SessionInfo`: inside the `claude-code` block below, that name is the engine's own type.
export type SessionReading = {
  model: string
  contextTokens: number | null
  contextWindow: number
  contextPercent: number | null
  limits: RateWindow[]
  costUsd: number | null
  readAt: number
}

export type Reading = { contextPercent: number | null; costUsd: number | null }

export type RunningCommand = { id: string; command: string; startedAt: number; isBackground: boolean }

export type ThemeName = 'auto' | 'tokyo-night' | 'catppuccin' | 'pokemon' | 'stardew'

export type Layout = 'compact' | 'boxed'

export type SectionId = 'session' | 'running' | 'campaign' | 'tasks' | 'tips'

export type Prefs = { theme: ThemeName; layout: Layout; collapsed: SectionId[] }

declare module 'claude-code' {
  interface PluginState {
    'campaign-panel': {
      snapshot: Shaped<Snapshot | null>
      check: Shaped<CheckRun | null>
      session: Shaped<SessionReading | null>
      running: Shaped<RunningCommand[]>
      prefs: Shaped<Prefs>
      alerted: Shaped<string[]>
      history: Shaped<Reading[]>
    }
  }
}
