# Use cases

What aside does in each situation. Installing it and every command in one list are in the [README](../README.md).

- [Note an idea while Copilot works](#note-an-idea-while-copilot-works)
- [Comment on what Copilot wrote](#comment-on-what-copilot-wrote)
- [Look at the queue and tidy it](#look-at-the-queue-and-tidy-it)
- [Turn the queue into a plan](#turn-the-queue-into-a-plan)
- [Run the plan](#run-the-plan)
- [Answer a step that asks you](#answer-a-step-that-asks-you)
- [Let aside act when Copilot answers](#let-aside-act-when-copilot-answers)
- [Keep ideas for no project](#keep-ideas-for-no-project)
- [Work in several sessions at once](#work-in-several-sessions-at-once)

## Note an idea while Copilot works

Start a message with `+` and press Enter, while Copilot works or between replies. The message never reaches Copilot: Copilot's hook sees it first and holds it back, a line in the session says it was queued, and the status bar script, if you use it, counts it. A message that ends with ` +` is queued whole. When every line of a message starts with `+`, each line is an entry of its own; otherwise the whole message is one.

The hook runs at the next model boundary, so a `+` typed in the middle of a long tool call is queued when that call ends, not at once.

With `tidy` on, the session model fixes the spelling and wording of what you typed once it is stored, never of what you copied. It is off by default; turn it on with `/aside config tidy on`.

## Comment on what Copilot wrote

Copy a fragment of Copilot's work and type a comment on it: `+?` a question, `+!` a change, `+-` something to drop and `++` something to dig deeper into. aside looks for a fragment of five words or more in the project's markdown files, so the comment knows its file and line. Text it cannot find stays a plain quote, and the session says why.

A comment can also be a tag in a markdown file, such as `<!-- ? what about Windows -->`: aside reads the tags of the markdown files Copilot wrote or edited this session, and of any file you name with `/aside scan FILE`.

## Look at the queue and tidy it

`/aside` prints the queue, the tags in files and the plan, numbered, with the plan on top while a run goes on. It is text in the session, so it scrolls away with the rest; run it again to see the current state.

- **`/aside pop [N]`** takes the first entry, or entry N, off the queue and opens it in a dialog; what you confirm is sent to Copilot.
- **`/aside edit N`** opens entry N in a dialog and queues it again, in the same place, still pointing where it did.
- **`/aside move N M`**, **`/aside remove N ...`** and **`/aside clear`** reorder and empty the queue. `mv` and `rm` are short for the first two, as `ls` is for `/aside list`.
- **`/aside undo`** brings back what the last clear took, or what the last plan or run took until Copilot has answered it.
- **`/aside find TEXT`** finds every entry, tag, step and idea of a queue that holds all the words, in any case and with or without accents, each with the number its own command takes.
- **`/aside import FILE`** queues the items of a markdown list in FILE, each an entry, leaving out ticked items and those already queued.
- **`/aside export [FILE]`** saves what `/aside` shows as Markdown, to `aside.md` or FILE.
- **`/aside help`** lists every command, with what each one takes.

The dialog for `pop` and `edit` needs a terminal where Copilot can ask for input. Without one, the two commands say so and leave the queue as it was.

## Turn the queue into a plan

`/aside plan` hands the queue and the new tags to Copilot as one prompt, and Copilot saves them as steps with the `aside_plan` tool. Related entries become one step; an entry Copilot finds unclear goes back to the queue as it was, with its question under the saved plan.

A plan with steps still to do is merged with the new entries. While a step runs, the queue is organized once that step ends, into steps after the plan's own, and a run with steps left waits for `/aside continue`.

With `planModel` set to `outside`, one question to the session model organizes the queue outside the conversation instead. It adds nothing to the conversation and works while Copilot does, but sees only the queue. The plan is saved only if the queue and the plan are still as the model was given them, and it leaves nothing for `/aside undo`.

## Run the plan

`/aside run all` sends the steps to Copilot one at a time. Each step's prompt says where it stands in the plan, and Copilot ends its reply with a `Result:` line, which the plan keeps. The last step of a run gets what every step said, and its reply ends with a summary of the run.

- **`/aside run`** runs only the next step, and `/aside run 3 1` only those steps, in that order.
- **With no step left to do**, `/aside run all` runs the queue instead, each entry and each new tag a step of its own.
- **`/aside stop`** lets the step running now finish, as the last one; a step not started yet does not start.
- **`/aside log`** lists the plans run to their end once another took their place, the last 5 with what each step did, and `/aside log N` any of the 20 it keeps.
- **A turn you interrupt** with the abort key ends the step as it stood and stops the run.

A slash command typed while Copilot works runs when the turn ends. Pressing Enter while Copilot waits on a foreground shell command detaches that command to the background; that is Copilot's behaviour, not aside's.

## Answer a step that asks you

A step that needs your answer or decision, such as a yes before a push, makes Copilot call the `aside_wait` tool. The step then waits for you: answer as usual, and Copilot goes on with that same step. Its reply to your answer ends the step, and the next step of the run starts by itself, unless Copilot asks again. `/aside continue` ends a step that waits without an answer.

- **Work in the background** that a step starts, such as a shell command or an agent, keeps the step running until its notification arrives. Your own messages meanwhile are not the step's, and `/aside continue` ends it sooner. Work that never ends by itself, such as a server a step starts, no longer holds the run: after `backgroundWait` (15 minutes by default) the step ends by itself and the next one goes out.
- **The last step of a run** sums the run up in the reply to your answer, or, when `/aside continue` ends it, in one more short turn.
- **`/aside stop`** on a step that waits ends it as it stands, and the run stops there.

## Let aside act when Copilot answers

By default the queue just waits. The `afterAnswer` setting makes aside hand it over by itself once Copilot finishes a reply: `plan` organizes it into steps, as `/aside plan` does, and `run all` runs it entry by entry, as `/aside run all` does. It never does so after its own prompts, while a step runs or waits, or while the plan has steps to do.

## Keep ideas for no project

Some ideas belong to no project. `+g` puts one on the global list and `+@work` in the queue named `work`, made by its first idea. They wait in every project: the status line counts them, but `/aside`, plan and run leave them out until you bring an idea into the project's queue.

- **`/aside q`** lists the global list and every named queue, with its count and its first three ideas.
- **`/aside g`** and **`/aside q work`** show one, and take the commands the queue does: `remove`, `edit`, `pop`, `move` and `clear`.
- **`/aside g here N`** moves ideas of the global list to this project's queue, and `/aside g add N` the other way.
- **`/aside q work rename office`** moves a queue to another name, merging it with any ideas already there.
- **`/aside q work local`** keeps a queue for this project alone, and `global` shares it again; the `newQueues` setting says which a queue made by its first idea is.

## Work in several sessions at once

Every session on the machine shares one store, under `~/.copilot/aside/`. Each project, the folder a session started in, has its own queue and plan, and every session in that folder sees them; the global list and the named queues are shared by all projects. The status bar line is kept per session.

Ideas added at once to the global list and the named queues never overwrite each other, as each idea there is stored on its own. A project's queue is one list, so two of its sessions adding at the very same moment can lose one of the ideas.
