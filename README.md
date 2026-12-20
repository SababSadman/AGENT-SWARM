# AGENT-SWARM

A Claude Code plugin that lets Claude and Codex work on a task together. Claude decides who does what, runs separate pieces at the same time, and checks the results. A live panel shows which agent is working on what.

It stays off until you mention it.

## What you need

| | Notes |
|---|---|
| **Claude Code** | Signed in. Built and tested on version 2.1.353; older versions may not show the panel. |
| **Codex** | The [Codex extension for VS Code](https://marketplace.visualstudio.com/items?itemName=openai.chatgpt), or the Codex CLI, signed in with your ChatGPT account. |
| **Node.js** | Version 20 or newer. |
| **Git** | Used to download the plugin. |

You don't need API keys. The plugin uses your existing Claude and Codex logins, and its work counts toward both plans' limits.

Tested on Windows 11 only. macOS and Linux may work but haven't been tried.

## Set it up

1. Check that Codex is signed in: open the Codex tab in VS Code and send it any message.

2. Install the plugin from a terminal:

   ```bash
   claude plugin marketplace add SababSadman/AGENT-SWARM
   claude plugin install agent-swarm@agent-swarm
   ```

   This turns it on for all your projects. To use it in one project only, run both commands in that project's folder with `--scope project` at the end.

3. Restart Claude Code. In VS Code, press `Ctrl+Shift+P` and choose **Reload Window**.

4. Start a new chat and try it:

   > Use agent swarm to review this project and list the three most useful fixes

## Use it

Name it in your message:

> Use agent swarm to build a landing page with a contact form and tests

You can also type:

| Command | What it does |
|---|---|
| `/agent-swarm:swarm <task>` | Starts a task with the swarm |
| `/swarm-panel` | Opens the live panel |

## How it works

1. The Claude model you're chatting with acts as the manager. It plans the split, writes short briefs, and reviews the results. Reading, coding, test runs and debugging go to cheaper workers, because everything the manager reads stays in its context and is paid for again on every later step. It does only tiny jobs itself (one lookup, or up to 2 files and about 30 lines), since every worker uses tokens just to start.
2. Pieces that don't depend on each other run at the same time: up to four Claude workers and four Codex jobs at once. Pieces that need earlier results run in the next wave.
3. Every worker runs at medium effort, or high for debugging, planning, reviews, new designs and retries. The plugin refuses Claude workers started without a model or with any other effort, and the Codex script does the same for Codex jobs.
4. Claude checks the results and reports back. If a worker fails, it gets one more try at high effort, then the work moves to a stronger model.

| Work | Starts with | If it's harder | Second opinion |
|---|---|---|---|
| Research | Claude Sonnet, medium (Haiku for plain lookups) | Claude Opus, high | GPT-6.2 Sol, high |
| Coding | GPT-6.2 Sol, medium (Sonnet when it needs project judgment) | Claude Opus, high | Whichever side didn't write it |
| Planning | The Claude model you're chatting with, or Sonnet, high | Claude Opus, high | GPT-6.2 Sol looks for gaps |
| Debugging | Claude Sonnet, high | Claude Opus or Sol, high | Whichever model hasn't tried yet |
| Design | Claude Sonnet, medium | Claude Opus, high | GPT-6.1 Terra checks screenshots |
| Screenshots | GPT-6.1 Terra, medium | Claude Opus, high | none |
| Builds and tests | Claude Haiku, returning only failures | Claude Sonnet, medium | none |
| Bulk simple work | Claude Haiku or GPT-6 Luna, medium | Claude Sonnet, medium | none |

When a job is several of the same thing, such as five pages, Claude and Codex work on different pages at the same time. Claude sets up the shared styles and data first so the pages match, gives the pages that need more judgment to Claude models and the plain ones to Codex, then has each side check the other's work.

This is a guide. Claude can choose differently when the task calls for it.

Running in parallel saves time, not tokens. The token savings come from using cheaper models, short instructions, and not splitting small jobs.

## See what the swarm used

[`swarm-report.mjs`](agent-swarm/scripts/swarm-report.mjs) reads this computer's own records and shows the tokens each swarm session used, split into the Claude manager, Claude workers and Codex workers. It needs only Node, which the plugin already uses.

```
node agent-swarm/scripts/swarm-report.mjs                    # every swarm session
node agent-swarm/scripts/swarm-report.mjs --session current  # the session it runs in
node agent-swarm/scripts/swarm-report.mjs --days 7 --top 3   # last 7 days, 3 biggest sessions
node agent-swarm/scripts/swarm-report.mjs --json             # machine-readable
```

Or ask Claude "what did the swarm use?" during a swarm task.

It shows:

- tokens per side and per model, with new tokens (fresh input, cache writes, output) apart from cached input, which costs far less;
- each session's workers: model, job, tokens, time and outcome;
- how much of your Codex 5-hour and weekly limits is used;
- things worth a look: workers too small to be worth starting, failed Codex jobs, Opus doing most of the Claude work, and sessions whose context grew past 300k.

It reports tokens, not dollars, because Claude and Codex count against separate limits. A session counts as a swarm session once it loaded the swarm skill or started a Codex job. Codex jobs run before this version saved no token counts, so their counts are taken from Codex's own logs.

## Design tools (optional)

For design and layout work, Claude picks one lead design skill for the job and adds others only when needed. These are separate projects by other people. The plugin works without them, but uses them if they're installed:

| Tool | Good for | Set it up |
|---|---|---|
| [Taste Skill](https://github.com/leonxlnx/taste-skill) | New websites and landing pages | `claude plugin marketplace add https://github.com/leonxlnx/taste-skill.git`<br>`claude plugin install taste-skill@taste-skill` |
| [Mobbin](https://github.com/mobbin/skills) | Seeing how real apps handle a screen. Needs a paid Mobbin plan. | `claude plugin marketplace add mobbin/skills`<br>`claude plugin install mobbin@mobbin` |
| [fontpool](https://github.com/travisvaleri/fontpool) | Finding and installing fonts | Follow the project's instructions for the server and its skill |
| [21st.dev](https://21st.dev) | React components, UI builds and layout reviews | Follow the instructions on its site |
| UI UX Pro Max | Palettes, styles and UX rules | Install the skill of that name |

It can also use Claude's own design tools, including its design canvas. To change which tool leads which job, edit [`design.md`](agent-swarm/skills/swarm/references/design.md).

## Safety

- Codex can only read files unless a task needs edits. Its edits stay inside the folder it's given.
- Two Codex jobs can't edit the same folder at once.
- Claude Fable and GPT Astra are never used without your approval.
- Your task instructions, and any files Codex reads, go to OpenAI through your own Codex account.

## Change the settings

- **Which model does what:** edit the table in [`SKILL.md`](agent-swarm/skills/swarm/SKILL.md).
- **Codex model names:** edit the list at the top of [`codex-run.mjs`](agent-swarm/scripts/codex-run.mjs). Do this if your plan doesn't include one of the models.

To run your own edited copy, clone the repo and install from that folder:

```bash
git clone https://github.com/SababSadman/AGENT-SWARM.git
claude plugin marketplace add ./AGENT-SWARM
claude plugin install agent-swarm@agent-swarm
```

## If something goes wrong

| Problem | Try this |
|---|---|
| "Codex was not found" | Install the Codex VS Code extension, or set `CODEX_BIN` to the full path of the Codex program. |
| The panel doesn't open | Type `/swarm-panel`. If that does nothing, update Claude Code and reload. |
| It doesn't start | Write "agent swarm" in your message, or use `/agent-swarm:swarm`. |
| A Codex job fails straight away | Check that Codex is signed in and hasn't reached its limit. |
| Codex is too slow | Ask for "agent swarm, fast". This uses up your Codex limit sooner. |

The panel shows only the Codex jobs this plugin starts, not chats from the Codex tab. Job records are saved in `.claude/agent-swarm/jobs` in your user folder, and you can delete them at any time.

## Remove it

```bash
claude plugin uninstall agent-swarm@agent-swarm
claude plugin marketplace remove agent-swarm
```
