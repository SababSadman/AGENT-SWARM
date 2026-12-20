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

1. Claude reads the task and decides whether splitting it is worthwhile. It does small jobs itself, because every extra worker uses tokens just to start.
2. Pieces that don't depend on each other run at the same time, up to four at once.
3. Claude checks the results and reports back. If a model fails twice, the work moves to a stronger one.

| Work | Usually goes to | If it's harder |
|---|---|---|
| Research | Claude Haiku or Sonnet | Claude Opus |
| Coding | GPT-6.2 Sol | Claude Opus |
| Planning | The Claude model you're chatting with | Claude Opus |
| Debugging | GPT-6.2 Sol | Sol at high effort, then Claude Opus |
| Design | Claude Sonnet | Claude Opus |
| Screenshots | GPT-6.1 Terra | Claude Opus |
| Bulk simple work | GPT-6 Luna or Claude Haiku | Claude Sonnet |

This is a guide. Claude can choose differently when the task calls for it.

Running in parallel saves time, not tokens. The token savings come from using cheaper models, short instructions, and not splitting small jobs.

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
