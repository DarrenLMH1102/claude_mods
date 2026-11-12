export type Criterion = { id: string; isPassed: boolean }

export type PhaseTask = { id: string; task: string; isDone: boolean }

export type Snapshot = {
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
  refreshedAt: string
  error: string | null
}

export type CheckRun = { summary: string; isOk: boolean; at: string }

export type RateWindow = { kind: string; percentUsed: number; resetsAt: string | null }

export type SessionInfo = {
  model: string
  contextTokens: number | null
  contextWindow: number
  contextPercent: number | null
  limits: RateWindow[]
  costUsd: number | null
  readAt: number
}

export type RunningCommand = { id: string; command: string; startedAt: number; isBackground: boolean }

declare module 'claude-code' {
  interface PluginState {
    'campaign-panel': {
      snapshot: Shaped<Snapshot | null>
      check: Shaped<CheckRun | null>
      session: Shaped<SessionInfo | null>
      running: Shaped<RunningCommand[]>
    }
  }
}
