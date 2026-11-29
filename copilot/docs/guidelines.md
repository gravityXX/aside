# Guidelines

How the code in this repository is designed, written, tested and released. Read it before implementing a change, changing the architecture or reviewing one. How to run things is in [CONTRIBUTING.md](../CONTRIBUTING.md).

## 1. Using this file

1. A rule holds always. A rule that starts with **Prefer** holds unless the code around it has a reason not to.
2. Breaking a rule needs a comment at that spot saying why.
3. A review cites a rule by its number, such as 3.4.
4. When the code and this file disagree, fix one of them in the same pull request. A new rule comes with its reason.

## 2. Architecture

### Layers

`src/` is built in layers. A file imports from its own layer or the ones below it, never from above:

- **`src/extension.ts`** - the entry Copilot loads: it joins the session and hands it to `build.ts`. Nothing else is decided there.
- **`src/build.ts`** - every hook, event, tool and command the extension has, each handing its call to the function that does the work. It builds a turn out of Copilot's events (3.12) and takes the session as an argument, so a test builds it over a fake one.
- **`src/copilot.ts`** - the one file that makes the session's own calls (`log`, `send`, `ui.input`, `rpc.ui.ephemeralQuery`) and the one that spawns processes. It binds them to the `Kit`.
- **`src/features/`** - what the extension does: `capture` (a typed `+` to a stored entry), `queue` (the listing and the commands on entries), `plan` (handing the queue over, the commands that run it, the start and end of a turn), `steps` (the life of the step running), `plantool` (the two tools Copilot reaches the plan through), `planner` (organizing the queue on a model call of its own), `background` (the work a step's turn leaves going), `global` (the global list and the named queues: ideas for no project), `history` (the log of plans run to their end), `find` (`/aside find`), `importing` (`/aside import`), `config` (`/aside config`) and `commands` (`/aside` and its help). Within the layer `commands` imports the others, `plan` imports `steps`, `plantool`, `planner`, `queue` and `history`, `planner` imports `plantool`, `steps` and `queue`, `plantool` imports `queue` and `history`, `steps` imports `queue` alone, `background` imports nothing of it, `find` and `history` import `queue`, and `global` imports `capture`, `importing` and `queue`.
- **`src/context.ts`** - the settings and the session's state, made once per load and passed to the features.
- **`src/io/`** - the only files that reach the store and the machine: `store` (the project's own records and the status bar's band), `queues` (the queues of no project: a key per idea, and the records a session keeps of them), `queue` (the project queue's changes, one after another, and the take undo brings back), `plan` (the plan's changes, on a chain of their own) and `host`. Within the layer only `store` imports `queues`, to count them for the band.
- **`src/core/`** - plain functions with no `$`: `text`, `markdown`, `entries`, `listing`, `band` (the status bar's line), `pin` (where a comment points), `prompts`, `reduce` (what can happen to the step running, and what each of those does to the plan), `serial` (one chain of work that must not overlap) and `step`, which reads the step running from the flags the store keeps and writes it back, and is the only file that knows both shapes.
- **`src/kit.ts`**, **`src/events.ts`** and **`src/store.ts`** - the shape of what `copilot.ts` binds: the slice of Copilot every file below it is handed; the words the features hear a session in (a turn, a notice of finished work, a tool call); and the file store behind `Kit.store`. Any layer imports them.
- **`types/index.d.ts`** - the shapes of the stored data. Any layer imports types from it. It holds no import of its own.
- **`types/copilot-sdk.d.ts`** - the part of `@microsoft/copilot-sdk/extension` the extension uses. Copilot supplies the module at run time, so nothing is installed.

1. No files import each other in a circle, within a layer or across layers.
2. `core/` never imports from another layer and never receives `$`.
3. Only `io/` calls `$.store`, `$.fs`, `$.process` and `$.settings`. Features call `io/` functions instead.

### Where a new thing goes

| It is | It goes to |
| --- | --- |
| Text in, text out: parsing, formatting, prompts | `core/` |
| Reading or writing the store, files, processes, the clipboard | `io/` |
| Something the extension does, built from `core/` and `io/` | `features/`, in the file of its area |
| A new hook, event or tool | A line in `build.ts` that hands off to `features/` |
| A command | A row in `COMMANDS` and a `case` in `runCommand` |
| A setting | `SETTING_WORDS` in `context.ts`, read once in `settingsOf` |

4. **Prefer** a file of its own once an area passes about 400 lines, split by what the code does, not by kind of code.

### State

Each value lives where its lifetime fits:

- **`ctx.session`** - this load only: the turn, the clipboard reader, the plan's chained changes. A reload starts it over, so nothing in it may need to outlast one. The project queue's chain has the same lifetime but lives in `io/queue.ts`, as a module variable beside the queue it orders.
- **Atoms** (`band`, `files`) - values the status bar and the tag scan read, held in memory by `copilot.ts`; a new band is also written to the file the status bar script prints.
- **`$.store`** - the queue, the plan and what undo brings back. It lasts across sessions and every session on the machine shares it.

5. Store keys are made per project root by `projectKeys`; never a bare key. The one exception is the global list and the named queues, ideas outside a project's own queue: one key per idea, under `GLOBAL_IDEA` for the global list and `named:<name>:idea:` for any other queue, or `local:<scope>:<name>:idea:` for one of a single project, its scope a hash of the root, all of it in `io/queues.ts`, so sessions in different projects add and take them without writing over each other's, and a session's records for them (`global:editing:`, `cleared:<name>:`, or `cleared:local:<scope>:<name>:` for a local queue), named by the session.
6. What belongs to one session names it, since the store is shared (`Plan.active.sessionId`).
7. Stored data from the last release must still load. A new field is optional; renaming or removing one needs code that reads the old shape.
8. A flag in stored data is `isX?: true`, left out when false.
9. Changes that may overlap go one after another. The project queue is changed through `changeQueue` in `io/queue.ts`, which reads the stored list inside its chain and resolves once the change is written, so two quick entries never overwrite each other and what is read next holds the change. The takes undo brings back (hand-over, run, clear, plan) and the give-backs run on the same chain and read the queue inside it, and so do remove, move, edit, pop and the moves to and from another queue. Features never hold the queue's key: they read the queue through `readQueue`, only to list, count or check it, and only `io/queue.ts` stores it. Slow work that must keep that order, such as git or the clipboard for a typed entry, goes into `changeQueueAfter`'s first step, which runs before the change joins the chain, so the list is never held across it and a hand-over never waits on it. The plan is changed the same way through `changePlan`, so a step that ends and a planner that adds steps never save over each other. A change never waits for another one, on either chain, which would wait for it.
10. The step running is one state, not a set of marks: `StepState` in `types/index.d.ts`, a union of string literals (4.5), each state carrying only the fields it can have. `src/core/step.ts` holds both it and `StoredActive`, the flags the store keeps; `loadPlan` reads one into the other and `savePlan` writes it back, so the record itself does not change (2.7). Every state is built through `stepState`, which lays the keys out in one order: two plans that differ only in key order would make `changePlan` write when nothing moved and `savePlanSteps` drop a planner's whole save. Only `src/core/reduce.ts` reaches it, since nothing outside it moves the step (2.12).
11. The step may only go where `FOLLOWS` in `src/core/step.ts` says it can. That table is the graph `decide` executes, and the move is held to it twice through `mustFollow`: by `decide`, on the plan it just made, which names the event that got it wrong, and by `changePlan`, on the plan as it is written, which catches a change that never went through `decide`. A new state comes with its edges, and `step.test.ts` holds the graph to the shape a run must have: every state reached from a run starting, and a run able to end from every state. It throws rather than warns: a move the graph does not hold is a mistake in the code, and every entry point turns a throw into a sentence (4.10), so being wrong costs a sentence and a plan left as it was, where warning would cost a step quietly in a state nobody meant.
12. An event `src/core/reduce.ts` names is decided there and built nowhere else. `decide` answers with a new plan, the effects it asks the shell for, and the word the shell turns into a sentence; it sees no `$`, so what a move needs of the clock, the session or this process rides on the event. Every move of the step is an event: `features/` builds no state at all. What it still writes into a plan is a new plan saved over the old one (`replaceSteps`), which is the plan's own business rather than the step's, and the move that makes is "anything to none", which the graph holds from every state.

## 3. The Copilot extension

The extension runs on the extension API of GitHub Copilot CLI (`@microsoft/copilot-sdk/extension`): a process Copilot starts, which joins the session over JSON-RPC and gives it hooks, tools and slash commands. The API is experimental in Copilot 1.0.117, so this section is what was seen to hold there, not what a contract promises.

### Rules Copilot enforces when it loads the extension

1. The entry is one ES module named `extension.mjs`. `npm run build` bundles `src/extension.ts` into `extensions/aside/extension.mjs`, with `@microsoft/copilot-sdk/extension` left external since Copilot resolves it, and the bundle is committed, since Copilot loads it as it stands.
2. Nothing writes to stdout, which carries the protocol with Copilot. What the person reads goes through `session.log`.
3. Copilot loads extensions only under `copilot --experimental`. The hooks also fire for sub-agents, with `agentId` set; every handler of one returns at once for those.
4. The tools are `aside_plan` and `aside_wait`, each with `skipPermission` and `defer: 'never'`, and their names are fixed (`ctx.session.planTool`, `waitTool`): the model finds a deferred custom tool only through a search it has no reason to make, so the prompts name them.
5. A hook answers in data: `{ decision: 'block', reason }` keeps a prompt from the model and shows the reason, and `additionalContext` adds text for the model.
6. `build.ts` is the list of what the extension listens to: one function per hook or event, each handing its call on. A handler that needs a condition puts it in the function it calls, except the two that make a turn (3.12).

### Behaviour to design around

7. `/clear` loads the extension anew: module variables and `ctx` start over, `$.store` and the files stay.
8. A command, a tool or a turn's end holds the call that made it, so none of them sends a prompt itself. Submit from a timer, as `submitLater` does.
9. A slash command waits for the turn running, so `/aside` and `/aside stop` typed mid-turn run when it ends. What the person types with a `+` is read by `onUserPromptSubmitted` at the next model boundary of the turn, which is quick enough that nothing waits for it.
10. A command's text and a queued entry's line go through `session.log`; a passing line, a toast, is `session.log` with `ephemeral: true`.
11. A dialog is `session.ui.input`, and only where `capabilities.ui.elicitation` holds (`Kit.prompt.canEdit`). It is single-line.
12. Copilot gives a turn no id a hook can see, so the extension makes one. A prompt of the main agent opens a turn unless one is open (then the main agent takes the prompt into it), and the main agent's `assistant.idle` closes it: as an abort when an `abort` event came or the idle says `aborted`, as an error after a `session.error`, otherwise as an answer. Opens and closes go through one `serial` chain, in the order Copilot told them.
13. A question to the session's model outside the conversation is `rpc.ui.ephemeralQuery`. It has no system slot, so `system` and `prompt` travel in one message, and its answer never enters the history.
14. Work left in the background ends with a `<system_notification>` prompt, which comes to `onUserPromptSubmitted` and starts a turn of its own. A shell is named in it by its id, an agent by its name, which is why `background.ts` records the name an agent was started under. Pressing Enter on a prompt while a synchronous `bash` runs detaches that shell; to the plan it is work the step left going.
15. The status bar is the person's own setting: the extension writes the line to `<home>/band/<session id>.txt` and `extensions/aside/statusline.mjs` prints it, but nothing here edits Copilot's `settings.json`.
16. Work that waits on a long call (a model, a timer) while the person keeps typing reads what it was given first and saves only if that is still there, unchanged; otherwise it saves nothing and says so. What may move on meanwhile by design, as the steps of a running plan a planner adds to, is checked for what it is (the same steps), not for where it stands. One such call runs at a time (`planOutside`).
17. Several sessions share the store. Data more than one session writes at once gets a key per item rather than one list read and written back (the global list), and a command that moves data between two keys writes the place it goes first, so a failure between the writes leaves it in both, and running it again adds nothing twice.
18. Copilot starts the extension once per session, so `session.sessionId` names the session and `workingDirectory` of a hook names the project root, which is what `Kit.session` answers.

## 4. TypeScript

### Types

1. `strict` stays on.
2. No `any`. What comes from outside is `unknown` and narrowed, as `parseSteps` does with a tool's input. The one place `any` appears is `types/copilot-sdk.d.ts`, where Copilot's own payloads have no shape worth restating.
3. `!` only where the line before guarantees the value: a length check, a group the pattern must have matched.
4. `type`, not `interface`.
5. A closed set of values is a union of string literals (`Kind`, `StepMode`, `Name`), never a bare `string`.
6. **Prefer** a `switch` that covers every member of the union, so TypeScript flags a new member nobody handles.
7. Inputs are `readonly`. A function returns a new array or object rather than changing the one it was given; a value loaded to be saved back is the exception.
8. Optional settings and fields are read once, at the edge, into typed values (`settingsOf`, `parseEntries`), not checked again further in.

### Async and errors

9. Every promise is awaited or returned. A deliberate fire-and-forget is written `void f()`.
10. A call that may fail is caught where it is made and turned into `undefined`, `false` or a sentence for the person (`tryReadFile`, `.catch(() => undefined)`). No error reaches the person as a stack.
11. Time in the features comes from `$.clock` (`now`, `after`), never `Date` or `setTimeout`, so tests can drive it. `copilot.ts` and `build.ts` are where the real clock is read.

### Names

12. A boolean reads as a question: `isRunning`, `isOwnTurn`, `isPinned`, `canPlan`.
13. A function is named for what it does for the person: `popEntry`, `handOverQueue`, `refreshBand`. `tryX` returns `undefined` when it fails.
14. A constant that holds fixed data is `UPPER_CASE`: `KINDS`, `STEP_MARKER`, `SETTING_WORDS`.
15. The product's words mean one thing everywhere: an **entry** is an **idea** or a **comment**; a **tag** is a `<!-- ? -->` comment in a file; the **queue** holds entries; the **global list** holds ideas that belong to no project, and so does a **named queue** (`@work`) for every project, the global list being the one named `global`, while a named queue may instead be one project's alone (`/aside q work local`); a **plan** has **steps**; entries are **handed over** and steps **run**.

### Style

16. As in the files: two spaces, single quotes, no semicolons, trailing commas in multi-line literals. There is no formatter, so match the file: the long lines here are deliberate, and reflowing them buys nothing.
17. `import type` for types. Imports in groups: Node and the SDK, then `types/`, then the repository's files by layer.
18. **Prefer** early returns over nested `if`, and a blank line before the closing `return` of a longer function.
19. A pure helper that takes no `$` may be an arrow constant.

### Comments

20. A comment is a full sentence above a type, a field, a constant or a function: what it is, or why it is so.
21. It says what the code cannot: a limit of Copilot's, a race it avoids, a shape an earlier release stored, a simpler design that breaks, a consequence in another file. **The test is deletion**: cut the sentence, and if nothing is lost but words, it was never a comment. A name, a type or a member of a union that already says it leaves nothing to say, and a comment that restates the line under it is worse than none, since 4.22 makes it a line to keep true for no return.
22. A changed line comes with its comment changed, so no comment goes stale.
23. Every file under `src/` and `types/` opens with a comment: what belongs in it, what deliberately does not, and any rule it is under. It is not its own name in a sentence, nor its line from 2. Layers, which is written there once; it is what a reader needs before the first declaration and cannot get from either. `scripts/check_rules.py` refuses a file that opens without one.

## 5. What the person reads

1. A command returns one short sentence, or the listing. It says what happened and, when it helps, what comes next ("/aside run continues.").
2. A command's outcome is its returned text. Something that happens outside a command (a step ends, a run goes on) is a toast. A queued entry is the reason Copilot shows in place of the blocked prompt, so the person sees it where they typed it.
3. Numbers are the ones `/aside` shows, counted from 1 in the order setting.
4. Counts go through `formatCount`: `1 idea`, `2 ideas`.
5. A refusal says why and what would be accepted.
6. The text is plain English. A hyphen, never an em or en dash.
7. A prompt the extension writes for Copilot (`core/prompts.ts`) says that the extension sent it (`STEP_MARKER`, `COMPOSED_BY`) and tells Copilot exactly what to do in this step. A change to a prompt is tested on its full text.

## 6. Tests

1. Tests run with `vitest` (`npm test`). No other runner or library.
2. A test checks what the person or Copilot can see: what `/aside` shows (`aside()`), the prompts sent (`sent`), the lines logged (`logged`), what a hook answers, what a tool returns. Never internal functions or store keys.
3. The exceptions are `matching.test.ts`, `pin.test.ts`, `reduce.test.ts` and `step.test.ts`: the rules in `core/` that find a fragment, a heading or a tag, that settle which of the places a comment could be about wins, that move the step running, and that read it from the marks the store keeps and write them back, hold over every case the store can hold rather than over something the person sees, so they are tested directly and over the whole table of them.
4. A test acts through the helpers of `world()` in `tests/world.ts`: `type`, `aside`, `startTurn`, `endTurn`, `callTool`. A helper two files need belongs there.
5. The machine beneath the extension is a fake session and a temporary directory for the store. The extension's own files are never mocked.
6. Time moves only through `world()`'s clock; no real waits.
7. A test's name is a sentence about one behaviour, such as "a queued entry never reaches Copilot and says so in the reason". It may check several things that make up that behaviour.
8. A test lives in the file of its area: `typing`, `commands`, `plan`, `background`, `tools`, `matching`, `pin`, `reduce`, `step`. A new area gets a new file.
9. Every `feat:` comes with tests of what it adds. Every `fix:` comes with a test that fails without the fix.
10. **Prefer** exact expectations (`toEqual` on the whole listing) over `toContain`, so a stray line fails the test.

## 7. Commits, versions and CI

### Commits

1. Commit messages and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org): a type, then a short lower-case subject with no full stop, such as `fix: let undo bring back the tags a hand-over took`. CI checks both with `cz check`.
2. The type is chosen by what changes for users, knowing the release Commitizen makes of it:

| Type | Release | For |
| --- | --- | --- |
| `feat:` | minor | something new users can do or see |
| `fix:` | patch | a bug users hit |
| `refactor:`, `perf:` | patch | the code or its speed, same behaviour |
| `docs:`, `test:`, `ci:`, `build:`, `style:`, `chore:` | none | docs, tests, CI, tooling |
| `type!:` | minor while 0.x, then major | a break in what users rely on: commands, options, stored data |

3. One change per commit. A pull request releases at the strongest type among its commits.
4. The Copilot extension has no independent version; it ships with the version in the root `.claude-plugin/plugin.json` and the root `CHANGELOG.md`.

### CHANGELOG

5. A pull request that releases notes what changes for users under `## Unreleased` at the top of `CHANGELOG.md`. CI refuses it otherwise.
6. A note says what the person can now do, or what no longer goes wrong, in their words, not the code's. A `refactor:` says in one line that nothing changes in use.

### CI and versions

7. The root CI checks `copilot/` with `npm ci`, `npm run check` (`tsc`, `oxlint`, `vitest`, `scripts/check_rules.py`) and `npm run build`, and fails when the committed bundle differs from the build. The Copilot extension ships in the same release as the Claude Code plugin; the root `CHANGELOG.md`, version bump and Release workflow are authoritative.
8. Tool versions in CI are pinned (Commitizen, oxlint, actions by major). Raising one is a `ci:` commit of its own.
9. CI cannot run Copilot, which needs an account, so it never loads the extension. Run the end-to-end steps in CONTRIBUTING.md before a release that changes `build.ts` or `copilot.ts`; nothing else catches a change in Copilot's API.
10. The version stays 0.x while commands and stored data still change (`major_version_zero` in `.cz.toml`). 1.0.0 comes from one pull request that sets it to `false` and has a `!` commit.
11. `npx oxlint@1.89.0` passes with nothing to say. It is a linter, not a formatter, so it leaves the lines alone (4.16); its defaults stand, and `.oxlintrc.json` turns off only `unicorn/no-thenable`, which reads the plan's own `then` field, the steps to run next, as a promise.

## 8. The Python scripts

`scripts/check_rules.py` checks that the rule numbers in this file hold together: that each section runs 1, 2, 3 with none skipped or used twice, and that every rule the code, the tests and the docs cite exists. CI runs it, since nothing else keeps a citation honest when a rule is inserted.

1. Python 3.12 or newer, the standard library only. It runs from the repository root: `python3 scripts/check_rules.py`.
2. It is formatted with `uvx ruff@0.17.1 format --line-length 120 scripts`, linted with `uvx ruff@0.17.1 check scripts` and typed so that `uvx mypy@2.4.0 --strict scripts/check_rules.py` passes.

## 9. Review checklist

1. Is each change in its layer, with imports only downwards and no circle? (2.1 to 2.3)
2. Does a hook, event or tool handler return at once for a sub-agent, and does anything print to stdout? (3.2, 3.3)
3. Are the types tight: no `any`, no unguarded `!`, unions for closed sets? (4.1 to 4.6)
4. Is every promise awaited or voided on purpose, and every failing call caught? (4.9, 4.10)
5. Is new state in the place its lifetime needs, and does stored data from the last release still load? (2.5 to 2.10)
6. Does the person get a short, true sentence for every outcome, failures included? (5)
7. Do the tests check visible behaviour, and does each fix have a test that fails without it? (6)
8. Do the comments say why, and are they still true? (4.20 to 4.22)
9. Do the commit types and the CHANGELOG note match the release they make? (7)
10. Are the README, `/aside help` and `docs/use-cases.md` updated when a command or what it does changes?
11. Do the rule numbers still hold together? (8)
12. Have the checks run, with their real output?

```sh
npm run check
npm run build
# when a Python script changed
uvx ruff@0.17.1 format --check --line-length 120 scripts && uvx ruff@0.17.1 check scripts && uvx mypy@2.4.0 --strict scripts/check_rules.py
```

## 10. Decisions

Settled choices, with their reason, so they are not reopened by accident:

1. **TypeScript, bundled by esbuild** - Copilot loads one `.mjs` file, and the types catch mistakes against the extension API and the stored data while writing.
2. **Dev dependencies only** - `typescript` checks the types, `esbuild` makes the one file Copilot loads, `vitest` runs the tests and `@types/node` types Node. Nothing is installed at run time: the SDK is Copilot's own.
3. **Layers** - `build.ts` reads as the list of what the extension listens to, `core/` is pure and easy to test, and `io/` and `copilot.ts` are the only doors to the machine and the session.
4. **Tests of behaviour** - they survive a refactor, where tests of internals break with it.
5. **One release for both runtimes** - the Copilot extension ships with the Claude Code plugin under the root version and changelog, so users can install either runtime from the same repository version.
6. **0.x** - commands and stored data still change; 1.0.0 waits until they settle (7.10).
7. **The step's state as a union, read at the store's edge** - the marks a release stores stay as they are, so a session of an earlier one on the same machine reads the record unchanged (2.6, 3.17), while the features switch over one closed set and TypeScript flags a state nobody handled (4.6). Deriving the state on load, rather than storing it, keeps that out of 2.7's way for good.
8. **A record any 0.x release wrote is read, not migrated** - every session on the machine shares the store and two versions may run against it at once (2.6, 3.17), so an old shape is read where it is found and the code that reads it stays. With 7.10 keeping the version at 0.x while stored data still changes, the two rules together mean the reading code only grows: a new field is optional (2.7), a flag is left out when false (2.8), and a shape is replaced rather than renamed. The way out, when that cost outgrows the benefit, is one pull request that names a floor release and drops the readings below it; that is a `type!:` change (7.2), not a cleanup, and it comes with the release note to match.
9. **Two queues, not one** - the project's own queue and the queues no project owns stay two things, and the pairs of commands on them stay two sets. They differ in what the person can do, not only in how they are stored: a plan and a run take this project's queue alone, a queue every project sees holds ideas and no comments, and `/aside undo` brings back the last take of this queue where a named queue's own `undo` brings back what its last `clear` took. The ideas-only rule follows from what a comment is, not from laziness: it points at a file, a line, a heading or a quote, and such a place means nothing in another project. Counting the lines of the two and calling them duplication is the mistake this entry is here to stop.
10. **An extension, not a plugin with a UI** - Copilot's extension API has hooks, tools and slash commands but no panes, prompt-box access or per-key hooks. What the Claude Code version drew (the band, the list pane, the buttons) is text: `/aside` prints the listing, and the band is a status bar line. A prompt box filled with an entry to edit is a dialog.
