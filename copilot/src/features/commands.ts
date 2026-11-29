// /aside itself: the table of its commands, the one switch that calls them and the help. The
// table holds data only, and the help is built from it, so it cannot drift from what runs.

import { currentOutput, currentTask } from '../context'
import type { Context } from '../context'
import { MARKDOWN_PATH } from '../core/markdown'
import { describeError, shortenText } from '../core/text'
import type { Kit } from '../kit'
import { addEntries } from './capture'
import { isSettingName, runConfig } from './config'
import { findEntries } from './find'
import { showLog } from './history'
import { importFile } from './importing'
import { handOverQueue, runChosen, runEntries, runNext, runPlan, stopPlan } from './plan'
import { nameOldSteps } from './planner'
import { runGlobal, runNamed } from './global'
import { clearQueue, editEntry, exportListing, moveEntry, popEntry, removeEntries, restoreTaken, scanFile, showListing } from './queue'

type Name = 'list' | 'plan' | 'run' | 'continue' | 'stop' | 'log' | 'pop' | 'edit' | 'move' | 'remove' | 'clear' | 'undo' | 'find' | 'import' | 'scan' | 'export' | 'config' | 'g' | 'q' | 'help'

// A command's row: what it accepts and how help shows it. runCommand does the work.
type Command = {
  name: Name
  aliases?: readonly string[]
  // Whether the words after the name have this command's shape. Anything else is text to
  // queue, so "/aside send a summary to the team" queues that sentence.
  takes: (args: readonly string[]) => boolean
  // How the command is written in the usage line, and the lines /aside help gives it.
  usage?: string
  help: readonly string[]
}

const isNumber = (word: string | undefined) => word !== undefined && /^\d+$/.test(word)
const none = (args: readonly string[]) => args.length === 0
const oneNumber = (args: readonly string[]) => args.length === 1 && isNumber(args[0])

const COMMANDS: readonly Command[] = [
  {
    name: 'list',
    aliases: ['ls'],
    takes: none,
    help: ['/aside - show the queue and the plan; /aside list and /aside ls do the same'],
  },
  {
    name: 'plan',
    takes: none,
    usage: 'plan',
    help: ['/aside plan - have Copilot organize the queue into steps (related entries merged); while a step runs, the new steps go after the plan\'s own'],
  },
  {
    name: 'run',
    takes: args => none(args) || (args.length === 1 && args[0] === 'all') || args.every(isNumber),
    usage: 'run [N ... | all]',
    help: [
      '/aside run - run the next step of the plan; with no step left, the first entry of the queue; a step that waits for you ends and its run goes on, as with /aside continue',
      '/aside run all - run the rest of the plan step by step; with no step left, each entry as its own step',
      '/aside run N [M ...] - run those steps of the plan, or those entries once no step is left to do',
    ],
  },
  {
    name: 'continue',
    takes: none,
    help: ['/aside continue - end the step that waits for your answer without one and go on, or go on with a paused run, as /aside run all does'],
  },
  {
    name: 'stop',
    takes: none,
    usage: 'stop',
    help: ['/aside stop - stop after the current step'],
  },
  {
    name: 'log',
    takes: args => none(args) || oneNumber(args),
    usage: 'log [N]',
    help: ['/aside log [N] - the plans run to their end, the last 5 with what each step did, or plan N of them'],
  },
  {
    name: 'pop',
    takes: args => none(args) || oneNumber(args),
    usage: 'pop [N]',
    help: ['/aside pop [N] - take the first entry (or entry N) out of the queue and edit it in a dialog, then send it'],
  },
  {
    name: 'edit',
    takes: oneNumber,
    usage: 'edit N',
    help: ['/aside edit N - rework entry N in a dialog and queue it again'],
  },
  {
    name: 'move',
    aliases: ['mv'],
    takes: args => args.length === 2 && isNumber(args[0]) && isNumber(args[1]),
    usage: 'move N M',
    help: ['/aside move N M - move entry N to place M; /aside mv N M does the same'],
  },
  {
    name: 'remove',
    aliases: ['rm'],
    takes: args => args.length > 0 && args.every(isNumber),
    usage: 'remove N [M ...]',
    help: ['/aside remove N [M ...] - remove entry N, or several at once; /aside rm N does the same'],
  },
  {
    name: 'clear',
    takes: none,
    usage: 'clear',
    help: ['/aside clear - empty the queue'],
  },
  {
    name: 'undo',
    takes: none,
    usage: 'undo',
    help: ['/aside undo - bring back what the last clear, or an unanswered plan or run, took'],
  },
  {
    name: 'find',
    takes: args => args.length > 0,
    usage: 'find TEXT',
    help: ['/aside find TEXT - the entries, tags, steps and ideas of every queue that hold all the words, in any case and with or without accents, each with its number'],
  },
  {
    name: 'import',
    // A file name with spaces is one name, as for /aside scan.
    takes: args => args.length > 0 && MARKDOWN_PATH.test(args.join(' ')),
    usage: 'import FILE',
    help: ['/aside import FILE - queue the items of a markdown list in FILE, each an entry, leaving out ticked ones and those already queued; the file stays as it is'],
  },
  {
    name: 'scan',
    // A file name with spaces is one name: the words are taken together.
    takes: args => args.length > 0 && MARKDOWN_PATH.test(args.join(' ')),
    usage: 'scan FILE',
    help: ['/aside scan FILE - read the tags of a file Copilot did not write in this session'],
  },
  {
    name: 'export',
    // One word: "/aside export the notes to report.md" is an idea, not a file to write.
    takes: args => args.length === 0 || (args.length === 1 && MARKDOWN_PATH.test(args[0]!)),
    usage: 'export [FILE]',
    help: ['/aside export [FILE] - save what /aside shows to aside.md, or to FILE (one word, ending in .md), as Markdown'],
  },
  {
    name: 'config',
    takes: args => args.length === 0 || isSettingName(args[0]!),
    usage: 'config [NAME WORD]',
    help: ['/aside config - show the settings; /aside config NAME WORD changes one (a word it takes, as the list shows)'],
  },
  {
    name: 'g',
    // Anything after it: a command on the global list, or an idea for it.
    takes: () => true,
    usage: 'g [TEXT | here N ... | add N ... | remove N ... | edit N | pop [N] | move N M | clear | undo | import FILE]',
    help: [
      '/aside g - show the global list: ideas that belong to no project',
      '/aside g TEXT - put TEXT on the global list, as "+g TEXT" would',
      '/aside g here N [M ...] - move ideas N of the global list to the end of this queue',
      '/aside g add N [M ...] - move ideas N of this queue (numbers as /aside shows them) to the global list',
      '/aside g remove N [M ...] | edit N | pop [N] | move N M | clear | undo | import FILE - the same as for the queue, on the global list',
    ],
  },
  {
    name: 'q',
    // Anything after it: the queues for no project, a command on one of them, or an idea for it.
    takes: () => true,
    usage: 'q [NAME [TEXT | here N ... | add N ... | remove N ... | edit N | pop [N] | move N M | clear | undo | import FILE | rename NEW | local | global]]',
    help: [
      '/aside q - show the named queues, for every project or for this one alone, and the global list among them',
      '/aside q NAME [TEXT] - show the queue NAME, or put TEXT in it, as "+@NAME TEXT" would; the commands of /aside g work on it too',
      '/aside q NAME clear | undo | rename NEW - empty it, bring back what its last clear took, or move it all to the queue NEW',
      "/aside q NAME local | global - keep the queue for this project alone, which then hides one of its name for every project here, or share it with every project",
    ],
  },
  {
    name: 'help',
    takes: none,
    usage: 'help',
    help: ['/aside help - this list'],
  },
]

const TEXT_HELP = '/aside TEXT - queue TEXT, as "+ TEXT" would ("/aside + run 3" for text that looks like a command)'

const HELP = [
  'Queue an idea: start a message with "+". When every line starts with "+", each line is its own entry.',
  'Already typed it? End the message with the mark after a space ("... +", "... +?", "... +g", "... +@work") and it is queued whole.',
  'Beside this queue: "+g idea" goes to the global list, "+@work idea" to the queue named work, made by its first idea for every project, or for this one with newQueues on local.',
  'Comment on what the agents wrote: copy a fragment in the terminal, then type',
  '  +? question   +! change   +- drop   ++ dig deeper',
  '  pin it yourself with @file, @file:42, @file#heading or #heading after the mark.',
  'In the editor, <!-- ? ... --> tags (? ! - +) in a markdown file count as comments too.',
  'With nothing new copied, a comment takes the last tool output.',
  '',
  ...COMMANDS.flatMap(command => command.help),
  TEXT_HELP,
].join('\n')

export const ASIDE_USAGE = `[${[...COMMANDS.flatMap(command => command.usage ?? []), 'TEXT'].join(' | ')}]`

const commandNamed = (word: string) => COMMANDS.find(command => command.name === word || command.aliases?.includes(word))

async function runQueue($: Kit, ctx: Context, args: readonly string[]) {
  if (args[0] === 'all') {
    return (await runPlan($, ctx)) ?? runEntries($, ctx)
  }
  if (args.length > 0) {
    return runChosen($, ctx, args.map(Number))
  }

  return runNext($, ctx)
}

async function runCommand($: Kit, ctx: Context, name: Name, args: readonly string[]): Promise<string> {
  const [first, second] = args
  switch (name) {
    case 'list':
      await nameOldSteps($, ctx)
      return showListing($, ctx)
    case 'plan':
      return handOverQueue($, ctx)
    case 'run':
      return runQueue($, ctx, args)
    case 'continue':
      return runQueue($, ctx, ['all'])
    case 'stop':
      return stopPlan($, ctx)
    case 'log':
      return showLog($, ctx, first === undefined ? undefined : Number(first))
    case 'pop':
      return popEntry($, ctx, first === undefined ? undefined : Number(first))
    case 'edit':
      return editEntry($, ctx, Number(first))
    case 'move':
      return moveEntry($, ctx, Number(first), Number(second))
    case 'remove':
      return removeEntries($, ctx, args.map(Number))
    case 'clear':
      return clearQueue($)
    case 'undo':
      return restoreTaken($)
    case 'find':
      return findEntries($, ctx, args.join(' '))
    case 'import':
      return importFile($, args.join(' '))
    case 'scan':
      return scanFile($, args.join(' '))
    case 'export':
      return exportListing($, ctx, args.join(' '))
    case 'config':
      return runConfig($, ctx, args)
    case 'g':
      return runGlobal($, ctx, args)
    case 'q':
      return runNamed($, ctx, args)
    case 'help':
      return HELP
  }
}

// Anything that is not a command is an entry to queue: "/aside add tests" as "+ add tests" would.
async function queueText($: Kit, ctx: Context, text: string) {
  return (await addEntries($, ctx, text.startsWith('+') ? text : `+ ${text}`, currentTask(ctx), currentOutput(ctx))) ?? HELP
}

export async function runAside($: Kit, ctx: Context, input: string) {
  const text = input.trim()
  const [word = '', ...args] = text.split(/\s+/)
  if (word === '') {
    // A step an earlier release titled with its text cut short gets a name, shown next time.
    await nameOldSteps($, ctx)
    return showListing($, ctx)
  }
  const command = commandNamed(word.toLowerCase())

  return command?.takes(args) ? runCommand($, ctx, command.name, args) : queueText($, ctx, text)
}

// A /aside that failed says so in a sentence of its own; what it had done stays, and /aside
// shows it.
export function asideFailed(input: string, error: unknown) {
  const typed = input.trim() === '' ? '/aside' : `/aside ${shortenText(input.trim(), 40)}`

  return `${typed} did not finish (${describeError(error)}). /aside shows where the queue and the plan stand.`
}