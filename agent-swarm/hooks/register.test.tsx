import { expect, mock, test } from 'claude-code/testing'

import { elapsed, mentions, prettyModel } from './register'

const PANE = {
  plugin: 'agent-swarm',
  component: 'Pane',
  requestId: 'agent-swarm',
  props: {
    title: 'Agent Swarm',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const
const RUN = 'node "x/scripts/codex-run.mjs" run --model sol --title "Fix astra page"'

test('only the person\'s own words count as a mention', () => {
  expect(mentions('use agent swarm to fix the login')).toBe(true)
  expect(mentions('Swarm: plan this')).toBe(true)
  expect(mentions('fix the login')).toBe(false)
  expect(mentions('open e:\\Projects\\AGENT SWARM\\a.ts')).toBe(false)
  expect(mentions('<ide_opened_file>AGENT SWARM is open</ide_opened_file> fix it')).toBe(false)
})

test('labels read well', () => {
  expect(prettyModel('claude-opus-5-5')).toBe('Opus 5.5')
  expect(prettyModel('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(prettyModel('gpt-6.2-sol')).toBe('GPT-6.2 Sol')
  expect(elapsed(80_000)).toBe('1m 20s')
})

test('asleep until named, then it runs', async ($, on) => {
  let ran = 0
  on('clock.now', () => ({ value: 1000 }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  on('tool.call', () => {
    ran++
    return { result: {} }
  })
  const say = (text: string) =>
    $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })

  expect((await say('fix the login')).context).toBe(undefined)
  expect((await $.tool.call({ tool: 'Skill', skill: 'agent-swarm:swarm' })).deny).toBeDefined()
  expect((await $.tool.call({ tool: 'Bash', command: RUN })).deny).toBeDefined()
  const batch = 'node "x/scripts/codex-run.mjs" batch jobs.json'
  expect((await $.tool.call({ tool: 'Bash', command: batch })).deny).toBeDefined()
  expect(ran).toBe(0)

  expect((await say('use agent swarm for this')).context?.length).toBe(1)
  expect((await $.tool.call({ tool: 'Skill', skill: 'agent-swarm:swarm' })).deny).toBe(undefined)
  expect((await $.tool.call({ tool: 'Bash', command: RUN })).deny).toBe(undefined)
  expect(ran).toBe(2)
})

test('Astra and Fable are refused when the person does not say yes', async ($, on) => {
  const ran: string[] = []
  let answer = 'No'
  on('clock.now', () => ({ value: 1000 }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('tool.call', (_, e) => {
    if (e.tool === 'AskUserQuestion') {
      const question = e.questions[0]?.question ?? ''
      return { result: { questions: e.questions, answers: { [question]: answer } } }
    }
    ran.push(e.tool)
    return { result: {} }
  })
  await $.prompt.submit({ text: 'swarm this', wait: false, origin: { kind: 'composer' } })
  const astra = { tool: 'Bash', command: RUN.replace('sol', 'astra --allow-astra') } as const
  const fable = { tool: 'Agent', description: 'Hard bug', prompt: 'x', model: 'fable', effort: 'high' } as const

  expect((await $.tool.call(astra)).deny).toBeDefined()
  expect((await $.tool.call(fable)).deny).toBeDefined()
  expect(ran.length).toBe(0)
  answer = 'Yes, this once'
  expect((await $.tool.call(astra)).deny).toBe(undefined)
  expect((await $.tool.call(fable)).deny).toBe(undefined)
  expect(ran.length).toBe(2)
})

test('swarm workers need a model and medium or high effort', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('tool.call', () => ({ result: {} }))
  type Extra = {
    subagent_type?: string
    model?: 'haiku' | 'sonnet' | 'opus'
    effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  }
  const agent = async (extra: Extra) =>
    (await $.tool.call({ tool: 'Agent', description: 'Find login code', prompt: 'x', ...extra })).deny

  expect(await agent({})).toBe(undefined) // asleep until named
  await $.prompt.submit({ text: 'swarm this', wait: false, origin: { kind: 'composer' } })

  expect(await agent({})).toMatch(/needs a model/)
  expect(await agent({ subagent_type: 'Explore', effort: 'medium' })).toMatch(/needs a model/)
  expect(await agent({ model: 'sonnet' })).toMatch(/medium or high/)
  expect(await agent({ model: 'opus', effort: 'xhigh' })).toMatch(/medium or high/)
  expect(await agent({ model: 'sonnet', effort: 'low' })).toMatch(/medium or high/)
  expect(await agent({ model: 'sonnet', effort: 'medium' })).toBe(undefined)
  expect(await agent({ model: 'opus', effort: 'high' })).toBe(undefined)
  expect(await agent({ model: 'haiku' })).toBe(undefined)
  expect(await agent({ subagent_type: 'reduce-ai-spend:recon', effort: 'high' })).toBe(undefined)
  expect(await agent({ subagent_type: 'reduce-ai-spend:architect' })).toMatch(/medium or high/)
  expect(await agent({ subagent_type: 'fork' })).toBe(undefined)
})

test('the panel draws on every surface', async ($, on) => {
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /No agents running/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Codex/ })).toBeDefined()
    await ui.unmount()
  }
})

test('the panel lists Claude agents and Codex jobs, and says when one ends', async ($, on) => {
  const clock = mock.clock(on, { now: 100_000 })
  const toasts: string[] = []
  let codex = { id: 'j1', model: 'gpt-6.2-sol', title: 'Write form', status: 'running', startedAt: 100_000, updatedAt: 100_000, endedAt: 0, note: '' }
  on('command.register', () => ({ value: { command: 'swarm-panel' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 's1' }))
  on('env.get', () => ({ value: 'C:/Users/me' }))
  on('fs.exists', () => ({ value: true }))
  on('fs.list', () => ({ value: [{ name: 'j1.json', kind: 'file', size: 1, mtimeMs: 1, isLink: false }] }))
  on('fs.read', () => ({ value: JSON.stringify(codex) }))
  on('agent.list', () => ({ value: [{ id: 'a1', description: 'Plan login', type: 'general-purpose', status: 'running', kind: 'local_agent', taskStatus: 'running', label: '', startTime: 100_000, cwd: '/', model: 'claude-opus-5-5', tokenCount: 0, tokenSamples: [], hasRow: true }] }))
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))
    return { value: undefined }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.prompt.submit({ text: 'use swarm', wait: false, origin: { kind: 'composer' } })
  await clock.advance(3000)

  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Opus 5.5 · Plan login/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /GPT-6.2 Sol · Write form/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /2 running/ })).toBeDefined()
  codex = { ...codex, status: 'failed', endedAt: 104_000, note: 'usage limit' }
  await clock.advance(3000)
  expect(await ui.find({ type: 'Text', text: /usage limit/ })).toBeDefined()
  expect(toasts.join()).toBe('GPT-6.2 Sol failed: Write form')
  await ui.unmount()
})
