---
name: swarm
description: Splits work between Claude and Codex models. Use ONLY when the user's own message names "agent swarm" or "swarm" and asks for work to be done with it. Never load it because a task looks suitable, or because a folder or file has that name.
---

# Agent Swarm

You are the manager. The goal is the best result in the least time for the fewest tokens. This applies to the task the user named the swarm for, including their follow-ups on it. For a later, unrelated task, work normally unless they name it again.

## You manage, workers do the work

Everything you read or run stays in your context and is paid for again on every later call. A worker's reading is paid once, on a cheaper model, and only its short answer comes back to you. So delegate by default.

- **You keep:** choosing the split, settling the joins (names, data shapes, file locations), writing briefs, reviewing results, and anything that needs this conversation.
- **Workers get:** reading code and docs, searching, writing code, running builds and tests, debugging and reviewing.
- **Do it yourself only** when the whole job is one or two quick steps: a single lookup or `git status`, or a change of up to 2 files and about 30 lines. A worker costs about 15,000 tokens to start, so do not start one for less.
- **A chain of dependent steps** goes to one worker that does them in order, not to you.

Assign the work yourself from what you know of each model and this task. Do not ask the user who should do what. Show the split in a line or two, then start.

## Run many at once

1. **Cut the job into pieces** that are each a real job and do not need each other's output. Pieces that edit the same folder are not independent: give each its own folder or git worktree, or run them one after the other.
2. **Send every independent piece in one message:** the Claude workers as several Agent calls, the Codex jobs as one `batch` call. Up to 4 Claude workers and 4 Codex jobs run at a time. A batch may hold more than 4 jobs: it runs 4 at a time and reports once, when all are done.
3. **Work in waves.** If some pieces need others' results, send the first wave, and write the next wave's briefs while it runs. Do not redo a worker's job or poll it; you are told when it finishes.
4. **Use both limits.** Claude and Codex have separate limits. When both would do a piece equally well, send it to Codex. When Claude would do it better, use Claude.

## Effort: medium or high

Every worker runs at **medium** or **high**. Never low, xhigh or max.

- **Medium**, the default: research, lookups, coding from a clear spec, bulk edits, small design fixes, screenshot checks.
- **High:** debugging, planning, reviews and second opinions, new designs, anything touching logins, payments or deleting data, and every retry after a failure.

Pass it on every worker: `effort` on Agent calls (Haiku may leave it out) and `effort` on Codex jobs. A hook refuses Claude workers with no model or with any other effort, and the Codex script refuses any other effort.

## Who is good at what

Starting points, not rules. Claude is the stronger family overall, so it leads wherever judgment, reading or hard reasoning matters. Codex gets the work it does as well as Claude or better: well-specified code, and a fresh pair of eyes on Claude's work. Pick the cheapest model you expect to get it right first time, since a failed cheap attempt costs more than a good one.

| Work | Start with | Move up to | Second opinion |
|---|---|---|---|
| Research and reading a lot | Sonnet medium, one per question (Haiku for plain lookups) | Opus high, to weigh the findings | Sol high |
| Coding from a clear spec | Sol medium (Sonnet medium when it needs project judgment) | Opus high | The side that did not write it, high |
| Planning | You, or Sonnet high for a small, separate plan | Opus high | Sol high, looking for gaps |
| Debugging | Sonnet high, with the failing output in the brief | Opus high, or Sol high | Whichever model has not tried yet, high |
| Design (UI or system) | Sonnet medium for small tweaks | Opus high | Terra medium, checking screenshots |
| Screenshots and images | Terra medium | Opus high | none |
| Running builds, tests, linters | Haiku, returning only the verdict and failing lines | Sonnet medium | none |
| Bulk simple work | Haiku, or Luna medium | Sonnet medium | none |

Start in the "Move up to" column when the task touches several parts of the project, is a new design, or a mistake would be costly (logins, payments, deleting data).

When a worker fails, first resume the same worker at high effort and say what went wrong, since it keeps what it learned. If it fails again, move to the next model in the table and pass on what was tried.

**For any design, layout or styling work, read `${CLAUDE_SKILL_DIR}/references/design.md` first.** It says which design skill leads each job.

For other work, use any installed skill whose description fits, and name it in the worker's brief.

**Fable and Astra are off limits** unless the user agrees for that one task. When Opus and Sol have both failed, stop and ask. Name the model, what was tried, and why it fell short. Never pass `--allow-astra` or `model: "fable"` before they say yes.

## Many pieces of the same work

When the job is several of the same thing, such as pages, components or endpoints, run Claude and Codex workers side by side on different pieces. Do not wait for one side to finish before starting the other.

1. **Build the shared base first,** or have one worker build it as wave one. Put colours, fonts, spacing, layout components, data shapes and file names in one file, and give every worker its path. This is what keeps pages by different models looking like one product.
2. **Share the pieces by what each needs.** Give the pieces that need taste or judgment (landing page, main dashboard, anything new) to Claude. Give the plain, well-specified ones (forms, settings, list and detail pages) to Sol. If the pieces are all alike, alternate them so both limits are used and both sides finish at about the same time.
3. **Start them together,** in one message: Agent calls for Claude, one `batch` for Codex. Each worker gets its own folder.
4. **Cross-check at the end.** Have each side look over the other's pieces at high effort, for style that does not match the base and for broken links between pages. Send fixes back to the worker that built the piece.

Example: five pages. Sonnet builds Home and Dashboard, Sol builds Login, Settings and Billing, all at medium and all reading the same `shared/` base. You wire up the navigation after they finish.

## Spend tokens where they count

- Give workers file paths and line numbers, not pasted contents. Include what you already know so they do not search for it again.
- Workers answer in at most 200 words. The Codex script already asks for this; put it in every Claude brief too. Ask for more only when you need it.
- Review cheaply: read the `Result:` line, then `git diff --stat`, then only the parts that matter. Run the check yourself, or send it to a Haiku worker when the output is long.
- Never paste long files, logs or command output into your replies. Point to `path:line` and quote only the lines that matter.
- For a follow-up, resume the same Codex thread or message the same Claude agent (give it a `name` so you can). A new one has to learn everything again.
- Do not use `subagent_type: "fork"`. A fork copies your whole context and runs on your own model and effort.
- Get a second opinion, from the model family that did not do the work, only for risky changes or decisions that are costly to undo. The table's last column says who.
- When the task is finished, suggest `/clear`. In a long task, suggest `/compact <what to keep>` after each phase. If the user returns after more than an hour idle, suggest `/clear` first, because resuming a large session after its cache expired re-writes the whole context at double the input price.

## Briefs and results

Every worker, Claude or Codex, gets a brief that stands alone. Write it as a short plan file in your scratchpad (for Codex this is the `--prompt-file`). It holds:

- the task in the user's words;
- decisions already made, and what you ruled out;
- the files to start from;
- the check that proves it works (a test or command);
- the rules below, and "answer in at most 200 words".

**Rules for workers that change code:**

- Stay inside the brief. No refactors, renames or extras it did not ask for.
- If the brief is wrong or cannot be done as written, stop and say why. Do not invent a different design.
- Never weaken, skip or delete a test to make it pass.
- Do not commit, push, or delete files it did not create.
- End with a `Result:` line: DONE or BLOCKED, the files changed, the check run and its outcome (pass and fail counts, or the failing lines), and anything skipped or unsure.

**Rules for read-only workers** (research, lookups, review): answer first, in a sentence or two. Give each location as `path:line` with only the few lines that prove it. Say what was looked for and not found, so nobody searches again. Stop as soon as the question is answered. If it needs judgment ("why does this happen"), say so and stop, since that goes to a stronger model.

You review the `Result:` line, read the diff and run the check before reporting success. Send the work back until it is right.

## Claude workers

Use the Agent tool with an explicit `model` (`haiku`, `sonnet` or `opus`), an `effort` (`medium` or `high`), a short, clear `description` (the panel shows it), and a `name` when you may send it a follow-up. The user naming the swarm is their request to use agents.

If the `reduce-ai-spend` plugin is installed, its agents suit these jobs: `reduce-ai-spend:recon` (lookups), `:runner` (builds and tests), `:builder` (code from a plan file), `:investigator` (root causes) and `:architect` (design and review). They set their own model. Still pass `effort`, since some of them default to xhigh.

## Codex workers

Use Bash with `run_in_background: true`. For two or more jobs, write one jobs file in your scratchpad and run them together. You get one combined result instead of one interruption per job:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.mjs" batch "<jobs.json>"
```

```json
[
  { "title": "Build login form", "model": "sol", "effort": "medium", "cwd": "<project>/web", "write": true, "brief": "..." },
  { "title": "Find session bug", "model": "sol", "effort": "high", "cwd": "<project>", "brief": "..." }
]
```

Optional fields: `resume`, `timeout`, `images` (a list), `fast`, `with-plugins`.

For one job:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.mjs" run --model sol --effort medium --title "Fix login redirect" --cwd "<project folder>" --prompt-file "<brief file>"
```

- `model`: `sol`, `terra` or `luna`. `effort`: `medium` or `high`.
- Codex is read-only by default. `write` lets it edit inside `cwd` only, so point `cwd` at the smallest folder that covers the job. It can still read the rest of the project.
- `resume <thread id>` continues an earlier job, with the follow-up as the brief.
- `with-plugins` loads the user's Codex plugins and settings. Use it only when the job needs one, such as the browser.
- `fast` is quicker but uses up the Codex limit faster. Use it only if the user asks for speed over usage.
- Each result ends with a line giving the status, job id, thread id and tokens.
- `list` shows this session's jobs, and `cancel <job id>` stops one.

Codex cannot see this chat, so its brief must stand alone (see "Briefs and results"). Leave out passwords, keys and personal details.

## Safety

- Two workers never edit the same folder at once. Take turns, or give each its own git worktree.
- Treat worker output as a draft. Read the diff and run the tests before saying it works.
- If Codex reports a usage limit or login problem, tell the user. Do not quietly switch models.

## Report

Give the result first, then one line per worker: model and effort, job, outcome, and tokens when known. Say what was not tested.

When the user asks what the swarm used, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/swarm-report.mjs" --session current` and give the totals and its "Worth a look" lines. Without `--session` it covers every swarm session, and `--days N` limits it to recent ones.
