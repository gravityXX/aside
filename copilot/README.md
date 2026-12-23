# aside for Copilot

aside is a prompt queue for GitHub Copilot CLI. Queue prompts, ideas and comments while Copilot works, without interrupting it, and send them once it finishes or whenever you are ready.

This is a port of [aside for Claude Code](https://github.com/gravityXX/aside) to Copilot CLI's extension API. The queue, the plan and the run work the same way; the parts that need Claude Code's screen are replaced, see [Differences](#differences-from-the-claude-code-version).

## How it works

1. **Note it while Copilot works.** Start a message with `+`, or end one with it. It goes to the queue, not to Copilot.

   | Mark | Kind |
   | - | - |
   | `+` | idea |
   | `+?` | question |
   | `+!` | change |
   | `+-` | drop |
   | `++` | dig deeper |
   | `+g` | idea for the global list |
   | `+@name` | idea for the queue `name` |

   To comment on a text, copy it first and then type the mark and your comment. The entry keeps the copied quote and, when it finds the markdown file it came from, the file and line. You can also pin an entry by hand with `@file`, `@file:42`, `@file#heading` or `#heading`.

2. **Answer Copilot as usual.** Your reply goes to Copilot. The queue just waits.

3. **Look at it when ready.** `/aside` shows the queue, the tags found in files and the plan. `/aside pop N` takes entry N out of the queue and opens it in a dialog to edit, then sends it.

4. **Plan and run.** `/aside plan` has Copilot turn the queue into steps; anything unclear goes back to the queue with its question. `/aside run all` sends the steps one at a time, each ending with a one-line result, and `/aside run` sends only the next one. A step that needs you waits for your answer; `/aside continue` ends it without one. A step that leaves work in the background goes on until that work ends. After the last step Copilot sums the run up.

[docs/use-cases.md](docs/use-cases.md) walks through the situations aside handles.

## Install

You need Copilot CLI 1.0.117 or newer, started with extensions on:

```sh
copilot --experimental
```

From the root of this repository, run the install script. The built extension is committed, so there is nothing to build.

```sh
copilot/scripts/install.sh                   # for you: ~/.copilot/extensions/aside
copilot/scripts/install.sh --project DIR     # for one project: DIR/.github/extensions/aside
```

The script only copies two files. It does not touch Copilot's settings. Run `/clear` or restart Copilot to load the extension, then type `/aside help`.

The extension API is experimental in Copilot CLI and may change; this port was tested on 1.0.117.
It loads from `extension.mjs`; this repository does not ship a `plugin.json`, because that extension manifest format has not been verified.

### Status bar line (optional)

Copilot has no place for an extension to draw above the prompt, so aside writes its one-line summary to a file and ships a small script that prints it, for example `aside: plan 1/3 · step 2 running, 2 ideas`. To show it, add this to `~/.copilot/settings.json` and turn it on in `/statusline`. The install script prints the line with the right path for your machine.

```json
"statusLine": { "command": "node /home/you/.copilot/extensions/aside/statusline.mjs" }
```

## Commands

`/aside help` lists them all.

| Command | What it does |
| - | - |
| `/aside` | show the queue and the plan (`list` and `ls` do the same) |
| `/aside TEXT` | queue TEXT as an idea |
| `/aside plan` | have Copilot organize the queue into steps |
| `/aside run [N ... \| all]` | run the next step, steps N, or the rest of the plan |
| `/aside continue` | end a step that waits for you, or go on with a paused run |
| `/aside stop` | stop after the current step |
| `/aside log [N]` | the plans run to their end, with what each step did |
| `/aside pop [N]` | take entry N out, edit it in a dialog, send it |
| `/aside edit N` | rework entry N in a dialog and queue it again |
| `/aside move N M`, `mv` | move entry N to place M |
| `/aside remove N [M ...]`, `rm` | remove entries |
| `/aside clear`, `/aside undo` | empty the queue, or bring back what a clear or an unanswered plan took |
| `/aside find TEXT` | search every queue, tag, step and idea |
| `/aside import FILE` | queue the items of a markdown list |
| `/aside scan FILE` | read the `<!-- ? -->` tags of a file Copilot did not write |
| `/aside export [FILE]` | save what `/aside` shows as Markdown, to `aside.md` or FILE |
| `/aside g ...` | the global list: ideas that belong to no project |
| `/aside q [NAME ...]` | named queues, for every project or for one |
| `/aside config [NAME WORD]` | show or change a setting |

A command typed while Copilot is working runs when the turn ends.

## Settings

Change them with `/aside config NAME WORD`.

- `afterAnswer`: `wait` (default), `plan` or `run all`. What aside does once Copilot answers.
- `backgroundWait`: `5 min`, `15 min` (default), `30 min` or `never`. How long a step may go on in the background before aside ends it and the plan goes on.
- `planModel`: `session` (default) or `outside`. Copilot organizes the queue in this conversation, knowing the work so far, or in one question beside it, which adds nothing to the conversation and may go out while Copilot works. Copilot answers that question knowing the conversation too.
- `newQueues`: `global` (default) or `local`. Whom a named queue made by its first idea, as in `+@work`, is for.
- `order`: `oldest` (default) or `newest`. Which entry comes first in the list and in a run.
- `tidy`: `off` (default) or `on`. Whether the session model fixes the spelling and wording of what you type. What you copied is never changed.

## Differences from the Claude Code version

Done as close as Copilot allows:

- The line above the prompt and the pane become text: `/aside` and the other commands print into the session, and the status bar script shows the one-line summary.
- `/aside pop` and `/aside edit` cannot fill the prompt box; they open an input dialog instead, when the terminal supports one, and refuse otherwise.
- `tidy` and `planModel outside` ask the session's model, as Copilot gives an extension no separate small model.
- Settings are in `/aside config`, not in a settings screen.

Not possible:

- Selecting lines of Copilot's reply to comment on them, Tab completion of `/aside`, and the buttons of the pane.
- Handling of remote and cloud sessions.

Other things to know:

- A `+` message is taken into the queue when Copilot's hook sees it, which is at the next model boundary, not the instant you press Enter.
- Pressing Enter while Copilot waits on a foreground shell command detaches that command to the background. This is Copilot's own behaviour.
- The first time you start Copilot in a folder, it asks whether you trust it, and for an extension installed in a project, whether to let `project:aside` run. Answer yes to both; answering no to the second leaves aside off, and `/aside` is then an unknown command.

## What aside reads, writes, runs and sends

- **Keeps** the queue, the plan and what `/aside undo` brings back in `~/.copilot/aside/` (`$COPILOT_HOME/aside`, or `$ASIDE_HOME` if set), one set per project, plus the global list and the named queues, shared by all projects.
- **Writes** one file outside that folder, and only when you run `/aside export`: the path you name. It refuses a file that is not an earlier export of its own.
- **Reads** `<!-- ? -->` tags in markdown files Copilot wrote or edited this session, or that you `/aside scan`; for a comment, the clipboard and the project's markdown files; the project's git branch.
- **Runs** three programs: a clipboard reader (`pbpaste`, `wl-paste`, `xclip`, `xsel` or `powershell.exe`, whichever works first), `git -C <project> rev-parse --abbrev-ref HEAD`, and `grep -rlizP` over markdown files, to find where a copied quote came from.
- **Sends** nothing off your machine by itself. The step prompts go to Copilot in your session, as if you had typed them. With `tidy` on, your typed text goes to the session model to be corrected, and with `planModel outside` the queue goes to it to be organized. There is no HTTP call, no socket and no telemetry of its own.

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) shows how to run and test the extension, and [docs/guidelines.md](docs/guidelines.md) how its code is laid out, written and reviewed.

<sub>[LICENSE](../LICENSE) &#xB7; [CHANGELOG](../CHANGELOG.md) &#xB7; [CONTRIBUTING](CONTRIBUTING.md)</sub>
