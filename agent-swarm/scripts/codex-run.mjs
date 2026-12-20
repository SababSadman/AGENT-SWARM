#!/usr/bin/env node
// Sends one task to the Codex CLI and records its status for the live panel.
//   node codex-run.mjs run --model sol --effort medium --title "..." [--write] < brief.txt
//   node codex-run.mjs batch jobs.json      several jobs at once, one combined result
//   node codex-run.mjs list
//   node codex-run.mjs cancel <job-id>
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const MODELS = { sol: 'gpt-6.2-sol', terra: 'gpt-6.1-terra', luna: 'gpt-6-luna' }
const NEEDS_APPROVAL = { astra: 'gpt-6.3-astra' }
// Medium for most jobs, high for debugging, planning and reviews (SKILL.md, "Effort").
const EFFORTS = ['medium', 'high']
const STALE_MS = 30_000
const MAX_PARALLEL = 4
// Every answer is read by Claude, so a long one is paid for twice.
const ANSWER_RULES = `

How to work: read only what you need, and batch file reads and commands into as few steps as you can. Stop when the goal is met.
How to answer: at most 200 words unless the task asks for more. Lead with the result, then file:line references, then anything unfinished or untested. Do not paste file contents or repeat the task.
Finish with one last line: "STATUS: done" if the goal is met, or "STATUS: blocked - <why>" if it is not.
`

const session = (process.env.CLAUDE_CODE_SESSION_ID || 'no-session').replace(/[^\w-]/g, '')
const root = process.env.AGENT_SWARM_HOME || path.join(os.homedir(), '.claude', 'agent-swarm', 'jobs')
const dir = path.join(root, session)

function fail(message, code = 2) {
  console.error(`agent-swarm: ${message}`)
  process.exit(code)
}

function save(job) {
  const file = path.join(dir, `${job.id}.json`)
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, JSON.stringify(job))
  try {
    fs.renameSync(temp, file)
  } catch {
    // Windows refuses the rename while the panel has the file open.
    fs.writeFileSync(file, JSON.stringify(job))
    fs.rmSync(temp, { force: true })
  }
}

function readJobs(folder) {
  if (!fs.existsSync(folder)) return []
  return fs.readdirSync(folder).filter(f => f.endsWith('.json')).flatMap(f => {
    try { return [JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8'))] } catch { return [] }
  })
}

/** Whether one folder is the other, or sits inside it. */
const overlaps = (a, b) => {
  const [x, y] = [a, b].map(f => path.resolve(f).toLowerCase().replace(/[\\/]+$/, '') + path.sep)
  return x.startsWith(y) || y.startsWith(x)
}

const isLive = job => job.status === 'running' && Date.now() - job.updatedAt < STALE_MS

function killTree(pid) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'])
  else try { process.kill(pid, 'SIGTERM') } catch {}
}

/** The user's Windows sandbox mode; without it Codex cannot run any command there. */
function windowsSandbox() {
  if (process.platform !== 'win32') return []
  let mode = 'unelevated'
  try {
    const config = fs.readFileSync(path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml'), 'utf8')
    const section = config.split(/^\[/m).find(part => part.startsWith('windows]')) ?? ''
    mode = /^sandbox\s*=\s*"(elevated|unelevated)"/m.exec(section)?.[1] ?? mode
  } catch {}
  return ['-c', `windows.sandbox="${mode}"`]
}

function findCodex() {
  if (process.env.CODEX_BIN) return process.env.CODEX_BIN
  const exe = process.platform === 'win32' ? 'codex.exe' : 'codex'
  const found = []
  for (const editor of ['.vscode', '.cursor', '.antigravity']) {
    const base = path.join(os.homedir(), editor, 'extensions')
    if (!fs.existsSync(base)) continue
    for (const name of fs.readdirSync(base)) {
      const version = /^openai\.chatgpt-(\d+(?:\.\d+)*)/.exec(name)?.[1]
      const bin = path.join(base, name, 'bin')
      if (!version || !fs.existsSync(bin)) continue
      for (const arch of fs.readdirSync(bin)) {
        const file = path.join(bin, arch, exe)
        if (fs.existsSync(file)) found.push({ file, editor, parts: version.split('.').map(Number) })
      }
    }
  }
  // VS Code's copy first, since that is the one in use; then the newest.
  found.sort((a, b) => {
    if ((a.editor === '.vscode') !== (b.editor === '.vscode')) return a.editor === '.vscode' ? -1 : 1
    for (let i = 0; i < 4; i++) {
      const diff = (b.parts[i] ?? 0) - (a.parts[i] ?? 0)
      if (diff) return diff
    }
    return 0
  })
  if (found[0]) return found[0].file
  for (const folder of (process.env.PATH || '').split(path.delimiter)) {
    const file = path.join(folder, exe)
    if (folder && fs.existsSync(file)) return file
  }
  fail('Codex was not found. Install the Codex VS Code extension, or set CODEX_BIN.')
}

async function run(argv) {
  let values
  try {
    ({ values } = parseArgs({ args: argv, options: {
      model: { type: 'string' }, effort: { type: 'string', default: 'medium' },
      title: { type: 'string' }, cwd: { type: 'string', default: process.cwd() },
      'prompt-file': { type: 'string' }, resume: { type: 'string' },
      image: { type: 'string', multiple: true }, write: { type: 'boolean', default: false },
      timeout: { type: 'string', default: '30' }, 'allow-astra': { type: 'boolean', default: false },
      fast: { type: 'boolean', default: false }, 'with-plugins': { type: 'boolean', default: false },
    } }))
  } catch (error) { fail(error.message) }

  const all = { ...MODELS, ...NEEDS_APPROVAL }
  const alias = Object.keys(all).find(k => k === values.model || all[k] === values.model)
  if (!alias) fail(`--model must be one of: ${Object.keys(MODELS).join(', ')}`)
  if (alias in NEEDS_APPROVAL && !values['allow-astra']) {
    fail('Astra needs the user\'s approval first. Ask them, then pass --allow-astra for that one task.', 3)
  }
  if (!EFFORTS.includes(values.effort)) fail(`--effort must be one of: ${EFFORTS.join(', ')}`)
  if (!values.title) fail('--title is required: it is what the panel shows')
  if (values.resume && !/^[\w-]+$/.test(values.resume)) fail('--resume takes a thread id')
  const minutes = Number(values.timeout)
  if (!(minutes > 0)) fail('--timeout takes minutes')
  const cwd = path.resolve(values.cwd)
  if (!fs.existsSync(cwd)) fail(`folder not found: ${cwd}`)
  if (!values['prompt-file'] && process.stdin.isTTY) fail('pipe the brief in, or use --prompt-file')
  const prompt = fs.readFileSync(values['prompt-file'] ?? 0, 'utf8')
  if (!prompt.trim()) fail('the brief is empty')

  const bin = findCodex()
  fs.mkdirSync(dir, { recursive: true })
  const now = Date.now()
  const job = {
    id: `${now.toString(36)}-${process.pid}`, model: all[alias], effort: values.effort,
    title: values.title.slice(0, 80), cwd, write: values.write, status: 'running',
    startedAt: now, updatedAt: now, endedAt: 0, pid: 0, threadId: values.resume ?? '', note: '',
  }
  save(job)
  if (values.write) {
    // Saved first, then checked: of two started together, only the earlier goes on.
    const isEarlier = j => j.startedAt < job.startedAt || (j.startedAt === job.startedAt && j.id < job.id)
    const clash = fs.readdirSync(root).flatMap(s => readJobs(path.join(root, s)))
      .find(j => j.id !== job.id && j.write && isLive(j) && isEarlier(j) && overlaps(j.cwd, cwd))
    if (clash) {
      fs.rmSync(path.join(dir, `${job.id}.json`), { force: true })
      fail(`"${clash.title}" (${clash.id}) is already editing this folder or one inside it. Wait, or use a git worktree.`, 4)
    }
  }
  const answerFile = path.join(dir, `${job.id}.md`)
  const args = ['exec', '--json', '--color', 'never', '--skip-git-repo-check', '--no-subagents',
    // Without the user's plugins and speed tier a job starts lighter and costs less.
    ...(values['with-plugins'] ? [] : ['--ignore-user-config', ...windowsSandbox()]),
    '-c', `service_tier="${values.fast ? 'priority' : 'default'}"`,
    '-m', job.model, '-c', `model_reasoning_effort="${job.effort}"`,
    '-s', values.write ? 'workspace-write' : 'read-only', '-C', cwd, '-o', answerFile]
  for (const image of values.image ?? []) args.push(`--image=${path.resolve(image)}`)
  if (values.resume) args.push('resume', values.resume)
  args.push('-')

  const child = spawn(bin, args, { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  job.pid = child.pid ?? 0
  save(job)

  let errorText = '', stderr = '', usage, timedOut = false, buffer = '', lastMessage = ''
  const onLine = line => {
    let event
    try { event = JSON.parse(line) } catch { return }
    if (event.type === 'thread.started') job.threadId = event.thread_id ?? job.threadId
    if (event.type === 'turn.completed') usage = event.usage
    if (event.type === 'turn.failed') errorText = event.error?.message ?? 'turn failed'
    if (event.type === 'error') errorText = event.message ?? errorText
    if (event.type === 'item.completed' && event.item?.type === 'agent_message') lastMessage = event.item.text ?? ''
  }
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()
    lines.forEach(onLine)
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000) })
  child.stdin.on('error', () => {})
  child.stdin.end(prompt + ANSWER_RULES)

  const beat = setInterval(() => {
    job.updatedAt = Date.now()
    // A missed heartbeat is harmless: the next one catches up.
    try { save(job) } catch {}
  }, 5000)
  const limit = setTimeout(() => { timedOut = true; killTree(child.pid) }, minutes * 60_000)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => { job.status = 'stopped'; killTree(child.pid) })
  }

  const code = await new Promise(resolve => {
    child.on('error', error => { errorText = error.message; resolve(1) })
    child.on('close', resolve)
  })
  clearInterval(beat)
  clearTimeout(limit)
  if (buffer) onLine(buffer)

  const said = fs.existsSync(answerFile) ? fs.readFileSync(answerFile, 'utf8').trim() : lastMessage.trim()
  const verdict = /\n?[*`]*STATUS:\s*(done|blocked)\b[\s:–—-]*([^\n]*?)[*`]*\s*$/i.exec(said)
  const answer = verdict ? said.slice(0, verdict.index).trim() || said : said
  const cancelled = fs.existsSync(path.join(dir, `${job.id}.cancel`))
  if (cancelled) job.status = 'stopped'
  if (job.status === 'running') job.status = code === 0 && answer ? 'done' : 'failed'
  if (job.status === 'done' && verdict?.[1].toLowerCase() === 'blocked') {
    job.status = 'failed'
    errorText = `blocked: ${verdict[2] || 'see the answer'}`
  }
  if (timedOut) { job.status = 'failed'; errorText = `timed out after ${minutes} min` }
  if (job.status === 'failed') job.note = (errorText || stderr.trim().split('\n').pop() || `exit code ${code}`).slice(0, 300)
  // Kept for swarm-report.mjs. Codex counts cached input inside input_tokens.
  if (usage) job.usage = { input: usage.input_tokens ?? 0, cached: usage.cached_input_tokens ?? 0, output: usage.output_tokens ?? 0 }
  job.endedAt = job.updatedAt = Date.now()
  for (let tries = 0; tries < 5; tries++) {
    try { save(job); break } catch { await new Promise(done => setTimeout(done, 200)) }
  }

  if (answer) console.log(answer)
  console.log(`\n--- agent-swarm: ${job.status} | ${job.model} ${job.effort} | ${Math.round((job.endedAt - job.startedAt) / 1000)}s` +
    ` | job ${job.id} | thread ${job.threadId || 'none'}` +
    (usage ? ` | tokens in ${usage.input_tokens} (cached ${usage.cached_input_tokens ?? 0}) out ${usage.output_tokens}` : ''))
  if (job.note) console.error(`agent-swarm: ${job.note}`)
  process.exitCode = job.status === 'done' ? 0 : 1
}

async function batch(file) {
  if (!file) fail('use: batch <jobs.json>')
  let jobs
  try { jobs = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (error) { fail(`cannot read ${file}: ${error.message}`) }
  if (!Array.isArray(jobs) || !jobs.length) fail('the jobs file must be a list of jobs')
  jobs.forEach((job, i) => {
    const name = `job ${i + 1}`
    if (!job?.title || !job.brief) fail(`${name} needs a title and a brief`)
    if (!(job.model in MODELS)) fail(`${name}: model must be one of ${Object.keys(MODELS).join(', ')}`)
    if (job.effort && !EFFORTS.includes(job.effort)) fail(`${name}: effort must be one of ${EFFORTS.join(', ')}`)
    const clash = job.write && jobs.slice(0, i).find(o => o.write && overlaps(o.cwd ?? '.', job.cwd ?? '.'))
    if (clash) fail(`"${clash.title}" and "${job.title}" both edit the same folder. Give each its own folder or worktree.`, 4)
  })
  const self = fileURLToPath(import.meta.url)
  const start = Date.now()
  const results = []
  const runOne = job => new Promise(resolve => {
    const args = [self, 'run', `--model=${job.model}`, `--title=${job.title}`, `--effort=${job.effort ?? 'medium'}`, `--cwd=${job.cwd ?? process.cwd()}`]
    for (const flag of ['write', 'fast', 'with-plugins']) if (job[flag]) args.push(`--${flag}`)
    if (job.resume) args.push(`--resume=${job.resume}`)
    if (job.timeout) args.push(`--timeout=${job.timeout}`)
    for (const image of job.images ?? []) args.push(`--image=${image}`)
    const child = spawn(process.execPath, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let text = ''
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', chunk => { text += chunk })
    }
    child.stdin.on('error', () => {})
    child.stdin.end(job.brief)
    child.on('error', error => resolve({ ok: false, text: error.message }))
    child.on('close', code => resolve({ ok: code === 0, text }))
  })
  let next = 0
  await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL, jobs.length) }, async () => {
    while (next < jobs.length) { const i = next++; results[i] = await runOne(jobs[i]) }
  }))
  results.forEach((result, i) => console.log(`## ${jobs[i].title}\n${result.text.trim()}\n`))
  const done = results.filter(result => result.ok).length
  console.log(`=== ${done} of ${jobs.length} jobs done in ${Math.round((Date.now() - start) / 1000)}s`)
  process.exitCode = done === jobs.length ? 0 : 1
}

function cancel(id) {
  const job = readJobs(dir).find(j => j.id === id)
  if (!job) fail(`no job ${id} in this session`)
  if (!isLive(job)) fail(`job ${id} is not running`)
  fs.writeFileSync(path.join(dir, `${id}.cancel`), '')
  killTree(job.pid)
  console.log(`Stopped ${id}`)
}

const [command, ...rest] = process.argv.slice(2)
if (command === 'run') await run(rest)
else if (command === 'batch') await batch(rest[0])
else if (command === 'cancel') cancel(rest[0])
else if (command === 'list') {
  for (const j of readJobs(dir)) console.log(`${j.id}  ${j.status === 'running' && !isLive(j) ? 'stopped' : j.status}  ${j.model}  ${j.title}`)
} else fail('use: run, batch, list, or cancel <job-id>')
