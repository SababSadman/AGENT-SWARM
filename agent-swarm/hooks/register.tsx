import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Job, Status, Swarm } from '../types'

const PANE = 'agent-swarm'
const TITLE = 'Agent Swarm'
const STALE_MS = 30_000
const EMPTY: Swarm = { activeSince: 0, jobs: [], now: 0 }
const swarm = atom({ plugin: 'agent-swarm', key: 'swarm' } as const, EMPTY, {
  shape: 'swarm-1',
})

const ICON = { running: '●', done: '✓', failed: '✗', stopped: '■' } as const
const NOT_THE_PERSON = [
  'task-notification',
  'scheduled-trigger',
  'peer',
  'peer-send-message',
  'plugin',
]

/** Whether the person's own words name the plugin; editor context and paths don't count. */
export const mentions = (text: string) =>
  /(?<![\\/\w])(agent[\s_-]*)?swarm\b(?![\\/])/i.test(
    text.replace(/<([a-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/gi, ' '),
  )

export const prettyModel = (id: string) => {
  const claude = /(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(id)
  if (claude) {
    const [, name = '', major, minor] = claude
    return `${name[0]?.toUpperCase()}${name.slice(1)} ${major}${minor ? `.${minor}` : ''}`
  }
  const gpt = /^gpt-([\d.]+)-(\w+)/.exec(id)
  if (gpt) return `GPT-${gpt[1]} ${gpt[2]?.[0]?.toUpperCase()}${gpt[2]?.slice(1)}`
  return id || 'Claude'
}

export const elapsed = (ms: number) => {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  return minutes ? `${minutes}m ${total % 60}s` : `${total}s`
}

const claudeStatus = (status: string): Status =>
  status === 'completed' || status === 'idle'
    ? 'done'
    : status === 'failed'
      ? 'failed'
      : status === 'killed'
        ? 'stopped'
        : 'running'

const codexJobs = async ($: EngineInterface, now: number): Promise<Job[]> => {
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  const dir = `${home}/.claude/agent-swarm/jobs/${await $.session.id()}`
  if (!(await $.fs.exists(dir))) return []
  const jobs: Job[] = []
  for (const entry of await $.fs.list(dir)) {
    if (!entry.name.endsWith('.json')) continue
    try {
      const raw = JSON.parse(await $.fs.read(`${dir}/${entry.name}`))
      const isLost = raw.status === 'running' && now - raw.updatedAt > STALE_MS
      jobs.push({
        id: String(raw.id),
        side: 'codex',
        model: String(raw.model),
        title: String(raw.title),
        status: isLost ? 'stopped' : raw.status,
        startedAt: Number(raw.startedAt),
        endedAt: isLost ? Number(raw.updatedAt) : Number(raw.endedAt),
        note: String(raw.note ?? ''),
      })
    } catch {
      // Caught halfway through a write: the next tick reads it whole.
    }
  }
  return jobs
}

const refresh = async ($: EngineInterface) => {
  const before = await read($, swarm)
  if (!before.activeSince) return
  const now = await $.clock.now()
  const old = new Map(before.jobs.map(job => [job.id, job]))
  const claude = (await $.agent.list())
    .filter(agent => agent.startTime >= before.activeSince)
    .map((agent): Job => {
      const status = claudeStatus(agent.status)
      return {
        id: agent.id,
        side: 'claude',
        model: agent.model ?? '',
        title: agent.description,
        status,
        startedAt: agent.startTime,
        endedAt: status === 'running' ? 0 : old.get(agent.id)?.endedAt || now,
        note: '',
      }
    })
  const fresh = [...claude, ...(await codexJobs($, now))]
  const ids = new Set(fresh.map(job => job.id))
  // The engine drops finished agents from its list; keep their last row.
  const gone = before.jobs
    .filter(job => !ids.has(job.id))
    .map(job =>
      job.status === 'running' && job.side === 'claude'
        ? { ...job, status: 'done' as const, endedAt: now }
        : job,
    )
  const jobs = [...gone, ...fresh].sort((a, b) => a.startedAt - b.startedAt).slice(-60)

  for (const job of jobs) {
    if (job.status === 'running' || old.get(job.id)?.status !== 'running') continue
    const word = job.status === 'done' ? 'finished' : job.status
    $.ui.toast(`${prettyModel(job.model)} ${word}: ${job.title}`)
  }
  const isRunning = jobs.some(job => job.status === 'running')
  if (isRunning || JSON.stringify(jobs) !== JSON.stringify(before.jobs)) {
    await update($, swarm, value => ({ ...value, jobs, now }))
  }
}

// Fable and Astra: the person decides in a dialog, whatever the model claims.
const approve = async ($: EngineInterface, model: string, task: string) => {
  try {
    const answer = await $.ui.ask(`Use ${model} for "${task}"?`, {
      header: 'Model',
      options: ['Yes, this once', 'No'],
    })
    return answer === 'Yes, this once'
  } catch {
    return false
  }
}

const UNCHECKED = 'Agent Swarm could not check this command. Try it again.'

// Built-in agents run on the manager's own model unless the call names one.
const BUILT_IN = ['', 'general-purpose', 'Explore', 'Plan', 'claude']
const EFFORTS = ['medium', 'high']

/** Why the swarm refuses this Claude worker; undefined lets it run (SKILL.md, "Effort"). */
export const workerRefusal = (e: { subagent_type?: string; model?: string; effort?: string }) => {
  const type = e.subagent_type ?? ''
  if (type === 'fork') return undefined // runs on the manager's model and effort whatever is passed
  if (!e.model && BUILT_IN.includes(type)) {
    return 'Agent Swarm needs a model on every worker, or it runs on yours. Call it again with model "haiku" (lookups, test runs), "sonnet" (most work) or "opus" (hard design, planning, review), and effort "medium" or "high".'
  }
  if (e.effort ? !EFFORTS.includes(e.effort) : e.model !== 'haiku') {
    return 'Agent Swarm runs workers at medium or high effort. Call it again with effort "medium" (most jobs) or "high" (debugging, planning, reviews, new designs, retries).'
  }
  return undefined
}

/** Why a shell command that starts a Codex job may not run; undefined lets it. */
const refusal = async ($: EngineInterface, command: string) => {
  if (!/codex-run\.mjs["']?\s+(run|batch)\b/.test(command)) return undefined
  if (!(await read($, swarm)).activeSince) {
    return 'Agent Swarm runs only when the user names it.'
  }
  const flags = command.replace(/--title\s+("[^"]*"|'[^']*'|\S+)/g, '')
  if (!/astra/i.test(flags)) return undefined
  const title = /--title\s+["']([^"']+)/.exec(command)?.[1] ?? 'this task'
  return (await approve($, 'GPT-6.3 Astra', title))
    ? undefined
    : 'The user did not approve Astra. Use another model or ask what they prefer.'
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'swarm-panel',
      description: 'Show which Claude and Codex agents are working on what',
    })
    let isBusy = false
    $.clock.every(1500, () => {
      if (isBusy) return
      isBusy = true
      void refresh($)
        .catch(error => $.ui.log(`refresh: ${error}`, { to: 'debug' }))
        .finally(() => {
          isBusy = false
        })
    })
    return next(e)
  })

  on('command.run', { command: 'swarm-panel' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    return { text: 'Agent Swarm panel opened.' }
  })

  // The on switch: nothing below runs until the person names the plugin.
  on('prompt.submit', async ($, e, next) => {
    const isPerson = !e.isMeta && !NOT_THE_PERSON.includes(e.origin.kind)
    const isCommand = e.command?.name === 'agent-swarm:swarm'
    if (!isPerson || !(isCommand || (!e.command && mentions(e.text)))) return next(e)
    const now = await $.clock.now()
    await update($, swarm, value => ({
      ...value,
      activeSince: value.activeSince || now,
    }))
    if (isCommand) return next(e)
    return next({
      ...e,
      context: [
        ...(e.context ?? []),
        'The user named the Agent Swarm plugin. If they want this task done with it, load the agent-swarm:swarm skill first. If they are only talking about it, answer normally.',
      ],
    })
  })

  on('tool.call', { tool: 'Skill' }, async ($, e, next) => {
    if (e.skill !== 'agent-swarm:swarm' && e.skill !== 'swarm') return next(e)
    if (!(await read($, swarm)).activeSince) {
      return { deny: 'Agent Swarm runs only when the user names it. Do the task normally.' }
    }
    void $.ui.open({ id: PANE, title: TITLE }).catch(() => {})
    return next(e)
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'Agent Swarm could not check that it was asked for.' },
  )

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const deny = await refusal($, e.command)
    return deny ? { deny } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: UNCHECKED }))

  on('tool.call', { tool: 'PowerShell' }, async ($, e, next) => {
    const deny = await refusal($, e.command)
    return deny ? { deny } : next(e)
  }).catch(($, e, next) => (next.called ? next(e) : { deny: UNCHECKED }))

  on('tool.call', { tool: 'Agent' }, async ($, e, next) => {
    if (!(await read($, swarm)).activeSince) return next(e)
    const deny = workerRefusal(e)
    if (deny) return { deny }
    if (!/fable/i.test(String(e.model ?? ''))) return next(e)
    if (await approve($, 'Claude Fable', e.description)) return next(e)
    return { deny: 'The user did not approve Fable. Use another model or ask what they prefer.' }
  }).catch(($, e, next) =>
    next.called ? next(e) : { deny: 'Agent Swarm could not check this model choice.' },
  )

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const { jobs, now } = await read($, swarm)
    const running = jobs.filter(job => job.status === 'running').length
    const row = (job: Job) => (
      <Box flexDirection="column">
        <Box justifyContent="space-between" gap={2}>
          <Text dimColor={job.status === 'done'} wrap="truncate-end">
            {ICON[job.status]} {prettyModel(job.model)} · {job.title}
          </Text>
          <Text dimColor>
            {job.status} {elapsed((job.endedAt || now) - job.startedAt)}
          </Text>
        </Box>
        {job.note !== '' && <Text color="error">{job.note}</Text>}
      </Box>
    )
    const group = (name: string, side: Job['side']) => {
      const mine = jobs.filter(job => job.side === side).slice(-12)
      return (
        <Box flexDirection="column">
          <Text bold>{name}</Text>
          {mine.length === 0 && <Text dimColor>Nothing yet</Text>}
          {mine.map(row)}
        </Box>
      )
    }
    return (
      <Box flexDirection="column" gap={1}>
        <Text>{running === 0 ? 'No agents running' : `${running} running`}</Text>
        {group('Claude', 'claude')}
        {group('Codex', 'codex')}
      </Box>
    )
  })
}
