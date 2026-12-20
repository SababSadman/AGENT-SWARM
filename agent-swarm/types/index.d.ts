export type Status = 'running' | 'done' | 'failed' | 'stopped'

export type Job = {
  id: string
  side: 'claude' | 'codex'
  model: string
  title: string
  status: Status
  startedAt: number
  endedAt: number
  note: string
}

export type Swarm = {
  /** When the person first named the plugin in this session; 0 until then. */
  activeSince: number
  jobs: Job[]
  now: number
}

declare module 'claude-code' {
  interface PluginState {
    'agent-swarm': { swarm: Shaped<Swarm> }
  }
}
