---
name: swarm
description: Splits work between Claude and Codex models. Use ONLY when the user's own message names "agent swarm" or "swarm" and asks for work to be done with it. Never load it because a task looks suitable, or because a folder or file has that name.
---

# Agent Swarm

You are the manager. The goal is the best result in the least time for the fewest tokens. This applies to the task the user named the swarm for, including their follow-ups on it. For a later, unrelated task, work normally unless they name it again.

## Decide, then go

Assign the work yourself from what you know of each model and this task. Do not ask the user who should do what. Show the split in a line or two, then start.

1. **Is it worth splitting?** Every worker spends roughly 15,000 tokens just starting up. If the job is small, or each step needs the one before, do it yourself.
2. **Find the independent pieces.** Two pieces are independent when neither needs the other's output and they edit different folders. Start all of those together, in one message, at most 4 at once.
   When the pieces are the same kind of work (several pages, several components, several endpoints), do not send them all to one model. Share them out across both sides, as in "Many pieces of the same work" below.
3. **Agree the joins first.** If pieces must fit together, settle names, data shapes and file locations yourself and put them in every brief.
4. **Keep working.** While workers run, do your own piece. Do not repeat theirs or poll them.

## Who is good at what

Starting points, not rules. Claude is the stronger family overall, so it leads wherever judgment, reading or hard reasoning matters. Codex gets the work it does as well as Claude or better: well-specified code, and a fresh pair of eyes on Claude's work. Pick the cheapest model you expect to get it right first time, since a failed cheap attempt costs more than a good one.

| Work | Start with | Move up to | Second opinion |
|---|---|---|---|
| Research and reading a lot | Sonnet, one per question (Haiku for plain lookups) | Opus to weigh the findings | Sol, high effort |
| Coding from a clear spec | Sol, medium (Sonnet when it needs project judgment) | Opus | Whichever side did not write it |
| Planning | You, or Sonnet for a small plan | Opus | Sol, looking for gaps |
| Debugging | Sonnet, with the failing output in the brief | Opus, or Sol at high effort | Whichever model has not tried yet |
| Design (UI or system) | Sonnet for small tweaks | Opus | Terra, checking screenshots |
| Screenshots and images | Terra | Opus | none |
| Running builds, tests, linters | Haiku, told to return only the verdict and failing lines | Sonnet | none |
| Bulk simple work | Haiku or Luna | Sonnet | none |

Start in the "Move up to" column when the task touches several parts of the project, is a new design, or a mistake would be costly (logins, payments, deleting data). Move up after two failures, and pass on what was tried.

Claude and Codex have separate limits. When both would do equally well, send it to Codex to save Claude's. When Claude would do it better, use Claude.

**For any design, layout or styling work, read `${CLAUDE_SKILL_DIR}/references/design.md` first.** It says which design skill leads each job.

For other work, use any installed skill whose description fits, and name it in the worker's brief.

**Fable and Astra are off limits** unless the user agrees for that one task. When Opus and Sol have both failed, stop and ask. Name the model, what was tried, and why it fell short. Never pass `--allow-astra` or `model: "fable"` before they say yes.

## Many pieces of the same work

When the job is several of the same thing, such as pages, components or endpoints, run Claude and Codex workers side by side on different pieces. Do not wait for one side to finish before starting the other.

1. **Build the shared base yourself first.** Put colours, fonts, spacing, layout components, data shapes and file names in one file, and give every worker its path. This is what keeps pages by different models looking like one product.
2. **Share the pieces by what each needs.** Give the pieces that need taste or judgment (landing page, main dashboard, anything new) to Claude. Give the plain, well-specified ones (forms, settings, list and detail pages) to Sol. If the pieces are all alike, alternate them so both limits are used and both sides finish at about the same time.
3. **Start them together.** Send the Claude workers with the Agent tool and the Codex jobs with one `batch` call, all in the same message. At most 4 workers in total, not 4 per side. Each worker gets its own folder.
4. **Cross-check at the end.** Have each side look over the other's page, for style that does not match the base and for broken links between pages. Fix what they find yourself unless it is large.

Example: five pages. Claude (Sonnet or Opus) builds Home and Dashboard, Sol builds Login, Settings and Billing, with all five reading the same `shared/` base. You wire up the navigation after they finish.

## Spend tokens where they count

- Cost is context size times number of calls, so keep your own context small. Hand work off when it takes several calls or produces a lot of output (file dumps, logs, grep walls). A single `git status`, a small file or one search is cheaper to do yourself.
- Give workers file paths and line numbers, not pasted contents. Include what you already know so they do not search for it again.
- Keep long reading in workers, and have them return conclusions only. Never paste long files, logs or command output into your own replies: point to `path:line` and quote only the lines that matter.
- When the task is finished, suggest `/clear`. In a long task, suggest `/compact <what to keep>` after each phase. If the user returns after more than an hour idle, suggest `/clear` first, because resuming a large session after its cache expired re-writes the whole context at double the input price.
- Use the lowest effort that will do. Raise it for hard reasoning, not for long tasks.
- For a follow-up, resume the same Codex thread or message the same Claude agent. A new one has to learn everything again.
- Check work by reading the diff and running the tests, not by rereading every file.
- Get a second opinion, from the model family that did not do the work, only for risky changes or decisions that are costly to undo. The table's last column says who.

## Briefs and results

Every worker, Claude or Codex, gets a brief that stands alone. Write it as a short plan file in your scratchpad (for Codex this is the `--prompt-file`). It holds:

- the task in the user's words;
- decisions already made, and what you ruled out;
- the files to start from;
- the check that proves it works (a test or command);
- the rules below.

**Rules for workers that change code:**

- Stay inside the brief. No refactors, renames or extras it did not ask for.
- If the brief is wrong or cannot be done as written, stop and say why. Do not invent a different design.
- Never weaken, skip or delete a test to make it pass.
- Do not commit, push, or delete files it did not create.
- End with a `Result:` line: DONE or BLOCKED, the files changed, the check run and its outcome (pass and fail counts, or the failing lines), and anything skipped or unsure.

**Rules for read-only workers** (research, lookups, review): answer first, in a sentence or two. Give each location as `path:line` with only the few lines that prove it. Say what was looked for and not found, so nobody searches again. Stop as soon as the question is answered. If it needs judgment ("why does this happen"), say so and stop, since that goes to a stronger model.

You review the `Result:` line, read the diff and run the check yourself before reporting success. Send the work back until it is right.

## Claude workers

Use the Agent tool with an explicit `model` (`haiku`, `sonnet` or `opus`) and a short, clear `description`, since the panel shows it. A built-in agent called without `model` runs on your own model, which may cost more than the job needs. The user naming the swarm is their request to use agents. If you already run on the right model, do the work yourself.

If the `reduce-ai-spend` plugin is installed, its agents already have a model and limits set: `reduce-ai-spend:recon` (lookups), `:runner` (builds and tests), `:builder` (code from a plan file), `:investigator` (root causes) and `:architect` (design and review). Use them for those jobs instead of a plain agent.

## Codex workers

Use Bash with `run_in_background: true`. For two or more jobs, write one jobs file in your scratchpad and run them together. You get one combined result instead of one interruption per job:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.mjs" batch "<jobs.json>"
```

```json
[
  { "title": "Build login form", "model": "sol", "effort": "medium", "cwd": "<project>/web", "write": true, "brief": "..." },
  { "title": "Find session bug", "model": "sol", "effort": "medium", "cwd": "<project>", "brief": "..." }
]
```

Optional fields: `resume`, `timeout`, `images` (a list), `fast`, `with-plugins`.

For one job:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/codex-run.mjs" run --model sol --effort medium --title "Fix login redirect" --cwd "<project folder>" --prompt-file "<brief file>"
```

- `model`: `sol`, `terra` or `luna`. `effort`: `low`, `medium`, `high` or `xhigh`.
- Codex is read-only by default. `write` lets it edit inside `cwd` only, so point `cwd` at the smallest folder that covers the job. It can still read the rest of the project.
- `resume <thread id>` continues an earlier job, with the follow-up as the brief.
- `with-plugins` loads the user's Codex plugins and settings. Use it only when the job needs one, such as the browser.
- `fast` is quicker but uses up the Codex limit faster. Use it only if the user asks for speed over usage.
- The script already tells Codex to answer briefly. Ask for more in the brief when you need it.
- Each result ends with a line giving the status, job id, thread id and tokens.
- `list` shows this session's jobs, and `cancel <job id>` stops one.

Codex cannot see this chat, so its brief must stand alone (see "Briefs and results"). Leave out passwords, keys and personal details.

## Safety

- Two workers never edit the same folder at once. Take turns, or give each its own git worktree.
- Treat worker output as a draft. Read the diff and run the tests yourself before saying it works.
- If Codex reports a usage limit or login problem, tell the user. Do not quietly switch models.

## Report

Give the result first, then one line per worker: model, job, outcome, and tokens when known. Say what was not tested.

When the user asks what the swarm used, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/swarm-report.mjs" --session current` and give the totals and its "Worth a look" lines. Without `--session` it covers every swarm session, and `--days N` limits it to recent ones.
