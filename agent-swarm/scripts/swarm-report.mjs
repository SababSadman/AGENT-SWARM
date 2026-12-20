#!/usr/bin/env node
// Token report for Agent Swarm sessions: the Claude manager, the Claude workers
// and the Codex workers side by side, read from this machine's own records.
//   node swarm-report.mjs                     every session that used the swarm
//   node swarm-report.mjs --session current   only the session this runs in
//   node swarm-report.mjs --days 7 --top 3
//   node swarm-report.mjs --project shop --json
//
// Claude: ~/.claude/projects/<project>/<session>.jsonl and its subagents folder.
// Codex: the job records codex-run.mjs writes, with token counts from the job
// itself or, for older jobs, from Codex's own log of that thread.
// Tokens only, no dollars: Claude and Codex bill against separate limits.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'

const projectsRoot = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects')
const jobsRoot = process.env.AGENT_SWARM_HOME || path.join(os.homedir(), '.claude', 'agent-swarm', 'jobs')
const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')

const SKILL = 'agent-swarm:swarm'
// Built in two parts so this file's own text never looks like a swarm command.
const COMMAND_TAG = '<command-name>/' + SKILL + '</command-name>'
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const SMALL_JOB = 30_000 // total tokens; a worker spends about 15k just starting
const MARATHON = 300_000 // manager context worth a /clear

let opts
try {
  ({ values: opts } = parseArgs({ options: {
    days: { type: 'string' }, session: { type: 'string' }, project: { type: 'string' },
    top: { type: 'string', default: '5' }, json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  } }))
} catch (error) { quit(error.message) }
if (opts.help) {
  console.log('use: swarm-report.mjs [--session <id>|current] [--days N] [--project <text>] [--top N] [--json]')
  process.exit(0)
}
const since = opts.days ? Date.now() - Number(opts.days) * 86_400_000 : 0
if (opts.days && !(Number(opts.days) > 0)) quit('--days takes a number')
const top = Math.max(0, Number(opts.top) || 0)
let wanted = opts.session
if (wanted === 'current') {
  wanted = process.env.CLAUDE_CODE_SESSION_ID
  if (!wanted) quit('--session current works only inside Claude Code')
}

function quit(message) {
  console.error(`swarm-report: ${message}`)
  process.exit(2)
}

const read = file => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
const json = file => { try { return JSON.parse(read(file)) } catch { return null } }
const mtime = file => { try { return fs.statSync(file).mtimeMs } catch { return 0 } }
const zero = () => ({ fresh: 0, cached: 0, written: 0, output: 0 })
const add = (into, t) => { for (const k of Object.keys(into)) into[k] += t[k] ?? 0; return into }
const fresh = t => t.fresh + t.written + t.output
const all = t => t.fresh + t.cached + t.written + t.output

// --- Claude --------------------------------------------------------------

/** Main transcripts by session id: { project, file }. */
function claudeSessions() {
  const out = new Map()
  let projects = []
  try { projects = fs.readdirSync(projectsRoot) } catch {}
  for (const project of projects) {
    let names = []
    try { names = fs.readdirSync(path.join(projectsRoot, project)) } catch { continue }
    for (const name of names) {
      const sid = name.slice(0, -6)
      if (name.endsWith('.jsonl') && UUID.test(sid) && sid.length === 36) {
        out.set(sid.toLowerCase(), { project, file: path.join(projectsRoot, project, name) })
      }
    }
  }
  return out
}

/** True when the session loaded the swarm skill or ran its command. Checked by
 * structure, not by text, so a chat that only mentions the swarm doesn't count. */
function usedSwarm(file) {
  const text = read(file)
  if (!text.includes(SKILL)) return false
  for (const line of text.split('\n')) {
    if (!line.includes(SKILL)) continue
    let rec
    try { rec = JSON.parse(line) } catch { continue }
    const content = rec.message?.content
    if (rec.type === 'assistant' && Array.isArray(content) &&
        content.some(b => b.type === 'tool_use' && b.name === 'Skill' && b.input?.skill === SKILL)) return true
    if (rec.type === 'user' && typeof content === 'string' &&
        content.trimStart().startsWith('<command-') && content.includes(COMMAND_TAG)) return true
  }
  return false
}

/** One entry per API call. Usage repeats on every content block of a message,
 * so calls are de-duplicated by message id. */
function claudeCalls(file, seen, { skipSidechain = false } = {}) {
  const calls = []
  for (const line of read(file).split('\n')) {
    if (!line.includes('"assistant"')) continue
    let rec
    try { rec = JSON.parse(line) } catch { continue }
    if (rec.type !== 'assistant' || (skipSidechain && rec.isSidechain)) continue
    const msg = rec.message ?? {}
    const u = msg.usage
    if (!u || !String(msg.model ?? '').startsWith('claude')) continue
    const key = msg.id ?? rec.requestId ?? rec.uuid
    if (seen.has(key)) continue
    seen.add(key)
    const t = { fresh: u.input_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0,
      written: u.cache_creation_input_tokens ?? 0, output: u.output_tokens ?? 0 }
    calls.push({ model: msg.model, ts: Date.parse(rec.timestamp) || 0, tokens: t, context: t.fresh + t.cached + t.written })
  }
  return calls
}

function claudeSide(sid, transcript) {
  const seen = new Set()
  const workers = []
  const folder = path.join(path.dirname(transcript.file), sid, 'subagents')
  let names = []
  try { names = fs.readdirSync(folder).filter(n => n.endsWith('.jsonl')).sort() } catch {}
  for (const name of names) {
    const file = path.join(folder, name)
    const calls = claudeCalls(file, seen)
    if (!calls.length) continue
    const meta = json(file.replace(/\.jsonl$/, '.meta.json')) ?? {}
    const models = [...new Set(calls.map(c => c.model))]
    const stamps = calls.map(c => c.ts).filter(Boolean)
    workers.push({
      side: 'Claude', title: meta.description || meta.agentType || name, type: meta.agentType || 'subagent',
      model: models.join(', '), status: meta.finished === false ? 'unfinished' : 'done',
      seconds: stamps.length ? Math.round((Math.max(...stamps) - Math.min(...stamps)) / 1000) : 0,
      calls: calls.length, tokens: calls.reduce((t, c) => add(t, c.tokens), zero()),
    })
  }
  const main = claudeCalls(transcript.file, seen, { skipSidechain: true })
  const byModel = {}
  for (const c of main) add(byModel[c.model] ??= zero(), c.tokens)
  return {
    manager: { calls: main.length, tokens: main.reduce((t, c) => add(t, c.tokens), zero()), byModel,
      peakContext: Math.max(0, ...main.map(c => c.context)) },
    workers,
    stamps: main.map(c => c.ts).filter(Boolean),
  }
}

// --- Codex ---------------------------------------------------------------

let rollouts
/** Codex's own logs by thread id, found once by file name. */
function rolloutIndex() {
  if (rollouts) return rollouts
  rollouts = new Map()
  const walk = dir => {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.name.endsWith('.jsonl')) {
        const id = UUID.exec(e.name)?.[0]
        if (id) rollouts.set(id.toLowerCase(), p)
      }
    }
  }
  walk(path.join(codexHome, 'sessions'))
  walk(path.join(codexHome, 'archived_sessions'))
  return rollouts
}

/** The thread's running token total and the limit reading, from its last token_count event. */
function lastTokenCount(file) {
  const lines = read(file).split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"token_count"')) continue
    let rec
    try { rec = JSON.parse(lines[i]) } catch { continue }
    const event = rec.payload?.type === 'token_count' ? rec.payload : rec.type === 'token_count' ? rec : null
    const total = event?.info?.total_token_usage
    if (total) return { total, limits: event.rate_limits ?? null, ts: Date.parse(rec.timestamp) || mtime(file) }
  }
  return null
}

const codexTokens = u => ({ fresh: Math.max(0, (u.input ?? u.input_tokens ?? 0) - (u.cached ?? u.cached_input_tokens ?? 0)),
  cached: u.cached ?? u.cached_input_tokens ?? 0, written: u.cache_write_input_tokens ?? 0, output: u.output ?? u.output_tokens ?? 0 })

function codexSide(sid) {
  const folder = path.join(jobsRoot, sid)
  let names = []
  try { names = fs.readdirSync(folder).filter(n => n.endsWith('.json')) } catch {}
  const jobs = names.map(n => json(path.join(folder, n))).filter(j => j?.id).sort((a, b) => a.startedAt - b.startedAt)
  let limits = null
  // Older jobs saved no tokens. Their thread's total, less what later jobs on
  // the same thread saved, goes to the earliest job without a record.
  const byThread = new Map()
  for (const j of jobs) if (j.threadId) (byThread.get(j.threadId) ?? byThread.set(j.threadId, []).get(j.threadId)).push(j)
  const filled = new Map()
  for (const [thread, list] of byThread) {
    const missing = list.filter(j => !j.usage)
    if (!missing.length) continue
    const file = rolloutIndex().get(thread.toLowerCase())
    const last = file && lastTokenCount(file)
    if (!last) continue
    if (last.limits && (!limits || last.ts > limits.ts)) limits = { ...last.limits, ts: last.ts }
    const t = codexTokens(last.total)
    for (const j of list) if (j.usage) for (const [k, v] of Object.entries(codexTokens(j.usage))) t[k] = Math.max(0, t[k] - v)
    filled.set(missing[0].id, t)
    for (const j of missing.slice(1)) filled.set(j.id, zero())
  }
  const workers = jobs.map(j => {
    const tokens = j.usage ? codexTokens(j.usage) : filled.get(j.id) ?? null
    return {
      side: 'Codex', title: j.title, type: 'codex', model: j.model, effort: j.effort,
      status: j.status, note: j.note || '', seconds: j.endedAt ? Math.round((j.endedAt - j.startedAt) / 1000) : 0,
      calls: 1, tokens: tokens ?? zero(), counted: Boolean(tokens), cwd: j.cwd,
    }
  })
  return { workers, limits, stamps: jobs.flatMap(j => [j.startedAt, j.endedAt]).filter(Boolean) }
}

/** The newest Codex limit reading on this machine, from the most recent log. */
function latestLimits() {
  const files = [...rolloutIndex().values()].sort((a, b) => path.basename(a).localeCompare(path.basename(b)))
  for (const file of files.slice(-3).reverse()) {
    const last = lastTokenCount(file)
    if (last?.limits) return { ...last.limits, ts: last.ts }
  }
  return null
}

// --- Gather --------------------------------------------------------------

const transcripts = claudeSessions()
let jobSessions = []
try { jobSessions = fs.readdirSync(jobsRoot).filter(n => UUID.test(n)).map(n => n.toLowerCase()) } catch {}

let ids
if (wanted) {
  const w = wanted.toLowerCase()
  ids = [...new Set([...transcripts.keys(), ...jobSessions])].filter(id => id.startsWith(w))
  if (!ids.length) quit(`no session starting with ${wanted}`)
} else {
  const recent = id => !since || mtime(transcripts.get(id)?.file) >= since || mtime(path.join(jobsRoot, id)) >= since
  ids = [...new Set(jobSessions)].filter(recent)
  for (const [id, t] of transcripts) if (!ids.includes(id) && recent(id) && usedSwarm(t.file)) ids.push(id)
}

const sessions = []
for (const sid of ids) {
  const transcript = transcripts.get(sid)
  const claude = transcript ? claudeSide(sid, transcript) : null
  const codex = codexSide(sid)
  const project = transcript?.project ?? ''
  if (opts.project) {
    const needle = opts.project.toLowerCase()
    if (!project.toLowerCase().includes(needle) && !codex.workers.some(w => w.cwd?.toLowerCase().includes(needle))) continue
  }
  const stamps = [...(claude?.stamps ?? []), ...codex.stamps]
  if (!stamps.length) continue
  const workers = [...(claude?.workers ?? []), ...codex.workers]
  sessions.push({
    session: sid, project, start: Math.min(...stamps), end: Math.max(...stamps),
    manager: claude?.manager ?? null, workers, codexLimits: codex.limits,
  })
}
if (!sessions.length) quit(wanted ? 'that session has no token records yet' : 'no Agent Swarm sessions found')

const rows = { manager: zero(), claude: zero(), codex: zero() }
const runs = { manager: 0, claude: 0, codex: 0 }
const byModel = {}
for (const s of sessions) {
  if (s.manager) {
    add(rows.manager, s.manager.tokens); runs.manager++
    for (const [m, t] of Object.entries(s.manager.byModel)) add((byModel[m] ??= { tokens: zero(), runs: 0 }).tokens, t)
  }
  for (const w of s.workers) {
    const key = w.side === 'Claude' ? 'claude' : 'codex'
    add(rows[key], w.tokens); runs[key]++
    for (const m of w.model.split(', ')) {
      const entry = byModel[m] ??= { tokens: zero(), runs: 0 }
      entry.runs++
      if (!w.model.includes(', ')) add(entry.tokens, w.tokens)
    }
  }
}
for (const m of Object.keys(byModel)) {
  // Count the manager's sessions as runs of its model too.
  byModel[m].runs += sessions.filter(s => s.manager?.byModel[m]).length
}
const totalNew = fresh(rows.manager) + fresh(rows.claude) + fresh(rows.codex)

// Things worth a second look, tied to the swarm's own rules.
const workers = sessions.flatMap(s => s.workers)
const small = workers.filter(w => w.counted !== false && all(w.tokens) > 0 && all(w.tokens) < SMALL_JOB)
const failed = workers.filter(w => w.side === 'Codex' && w.status === 'failed')
const uncounted = workers.filter(w => w.counted === false)
const marathons = sessions.filter(s => s.manager?.peakContext >= MARATHON)
const opusWorkers = workers.filter(w => w.side === 'Claude' && /opus/.test(w.model))
const hints = []
if (small.length) hints.push(`${small.length} worker${small.length > 1 ? 's' : ''} used under ${short(SMALL_JOB)} tokens in all. Jobs that small are often cheaper for the manager to do itself.`)
if (failed.length) hints.push(`${failed.length} Codex job${failed.length > 1 ? 's' : ''} failed or came back blocked, using ${short(failed.reduce((n, w) => n + fresh(w.tokens), 0))} new tokens. Check the briefs: missing files or checks are the usual cause.`)
if (opusWorkers.length && opusWorkers.reduce((n, w) => n + fresh(w.tokens), 0) > fresh(rows.claude) / 2) hints.push(`Most Claude worker tokens went to Opus (${opusWorkers.length} worker${opusWorkers.length > 1 ? 's' : ''}). Check each one needed it rather than Sonnet.`)
if (marathons.length) hints.push(`${marathons.length} session${marathons.length > 1 ? 's' : ''} let the manager's context pass ${short(MARATHON)}. Suggest /clear between tasks and /compact between phases.`)
if (uncounted.length) hints.push(`${uncounted.length} Codex job${uncounted.length > 1 ? 's have' : ' has'} no token record: Codex's log for the thread was not found.`)

const limits = latestLimits() ?? sessions.map(s => s.codexLimits).filter(Boolean).sort((a, b) => b.ts - a.ts)[0] ?? null
sessions.sort((a, b) => sessionNew(b) - sessionNew(a))

// --- Print ---------------------------------------------------------------

function sessionNew(s) { return (s.manager ? fresh(s.manager.tokens) : 0) + s.workers.reduce((n, w) => n + fresh(w.tokens), 0) }
function short(n) { return n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n) }
const pct = (part, whole) => (whole ? `${Math.round(100 * part / whole)}%` : '-')
const day = ts => new Date(ts).toLocaleDateString('en-CA')
const clock = ts => new Date(ts).toLocaleString('en-CA', { hour12: false }).replace(',', '').slice(0, 16)
const fit = (text, width) => (text.length <= width ? text.padEnd(width) : text.slice(0, width - 1) + '…')
const nums = cols => cols.map(c => String(c).padStart(9)).join('')
const model = m => m.replace(/^claude-/, '').replace(/^gpt-[\d.]+-/, '')

if (opts.json) {
  console.log(JSON.stringify({ totals: { ...rows, runs }, byModel, hints, codexLimits: limits, sessions }, null, 2))
  process.exit(0)
}

const first = Math.min(...sessions.map(s => s.start)), last = Math.max(...sessions.map(s => s.end))
console.log(`Agent Swarm tokens: ${sessions.length} session${sessions.length > 1 ? 's' : ''}, ${day(first)} to ${day(last)}`)
console.log('"new" is fresh input, cache writes and output. Cached input costs far less, so it is shown on its own.\n')
console.log(fit('', 32) + nums(['new', 'cached', 'output', 'share', 'runs']))
for (const [label, key] of [['Claude manager (main loop)', 'manager'], ['Claude workers', 'claude'], ['Codex workers', 'codex']]) {
  const t = rows[key]
  console.log('  ' + fit(label, 30) + nums([short(fresh(t)), short(t.cached), short(t.output), pct(fresh(t), totalNew), runs[key]]))
}

console.log('\n' + fit('By model', 32) + nums(['new', 'cached', 'output', 'share', 'runs']))
for (const [m, v] of Object.entries(byModel).sort((a, b) => fresh(b[1].tokens) - fresh(a[1].tokens))) {
  console.log('  ' + fit(m, 30) + nums([short(fresh(v.tokens)), short(v.tokens.cached), short(v.tokens.output), pct(fresh(v.tokens), totalNew), v.runs]))
}

if (top) {
  console.log(`\nSessions, most new tokens first${sessions.length > top ? ` (top ${top} of ${sessions.length})` : ''}`)
  for (const s of sessions.slice(0, top)) {
    const peak = s.manager ? `, manager peak context ${short(s.manager.peakContext)}` : ''
    console.log(`\n  ${s.session.slice(0, 8)}  ${day(s.start)}  ${s.project || '(no Claude transcript)'}  ${short(sessionNew(s))} new${peak}`)
    if (s.manager) {
      const models = Object.keys(s.manager.byModel).map(model).join(', ')
      console.log('    ' + fit(`manager   ${models}`, 50) + nums([short(fresh(s.manager.tokens)), short(s.manager.tokens.cached), short(s.manager.tokens.output)]))
    }
    for (const w of s.workers) {
      const who = w.side === 'Codex' ? `${model(w.model)} ${w.effort}` : model(w.model)
      const outcome = w.status === 'done' ? '' : `  ${w.status}${w.note ? `: ${w.note.slice(0, 60)}` : ''}`
      const tokens = w.counted === false ? ['?', '?', '?'] : [short(fresh(w.tokens)), short(w.tokens.cached), short(w.tokens.output)]
      console.log('    ' + fit(`${w.side.padEnd(7)}   ${fit(who, 14)} ${w.title}`, 50) + nums(tokens) + `  ${w.seconds}s${outcome}`)
    }
  }
}

if (hints.length) {
  console.log('\nWorth a look')
  for (const h of hints) console.log(`  - ${h}`)
}
if (limits) {
  const windows = [limits.primary, limits.secondary].filter(Boolean)
    .map(w => `${w.window_minutes >= 1440 ? `${Math.round(w.window_minutes / 1440)}-day` : `${Math.round(w.window_minutes / 60)}-hour`} window ${w.used_percent}% used`)
  if (windows.length) console.log(`\nCodex limit at ${clock(limits.ts)}: ${windows.join(', ')}. Claude's limit is not in these records.`)
}
