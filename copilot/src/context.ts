// Everything whose life is one load of the extension, and nothing whose life is longer: Copilot
// starts the extension anew on /clear, so what must outlast that belongs in the store. The
// settings are read once here and never checked again further in.

import type { Entry } from '../types'
import type { Order } from './core/entries'
import type { ClipboardState } from './io/host'

// What organizes the queue on /aside plan: Copilot in this conversation, or one question put to
// the session's model outside it.
export type PlanModel = 'session' | 'outside'

export type Settings = {
  readonly order: Order
  // Whether the session's model tidies each entry's own text once it is stored. Off by default:
  // every tidying is a request of its own.
  readonly tidy: boolean
  // What aside does by itself when Copilot finishes answering: wait for /aside, or take the
  // queue at once, as /aside plan or /aside run all would.
  readonly afterAnswer: 'wait' | 'plan' | 'run all'
  readonly planModel: PlanModel
  // Whom a named queue made by its first idea ("+@name", /aside q NAME TEXT, add or import) is
  // for: every project, or this one alone.
  readonly newQueues: 'global' | 'local'
  // How long a step may go on in the background before the extension ends it and the run goes
  // on, in milliseconds; undefined with the setting at never, which leaves it to /aside continue.
  readonly backgroundWait: number | undefined
}

// The words each setting accepts, as /aside config writes them and the file holds them.
export const SETTING_WORDS = {
  order: ['oldest', 'newest'],
  tidy: ['off', 'on'],
  afterAnswer: ['wait', 'plan', 'run all'],
  planModel: ['session', 'outside'],
  newQueues: ['global', 'local'],
  backgroundWait: ['5 min', '15 min', '30 min', 'never'],
} as const

export type SettingName = keyof typeof SETTING_WORDS

// What each setting is at without a word in the file.
export const SETTING_DEFAULTS: Record<SettingName, string> = {
  order: 'oldest',
  tidy: 'off',
  afterAnswer: 'wait',
  planModel: 'session',
  newQueues: 'global',
  backgroundWait: '15 min',
}

export type SettingsFile = Partial<Record<SettingName, string>>

// How long each word of the setting stands for, never being none of them.
const BACKGROUND_WAITS: Record<string, number | undefined> = { '5 min': 5 * 60_000, '15 min': 15 * 60_000, '30 min': 30 * 60_000, never: undefined }

const backgroundWaitOf = (given: unknown): number | undefined =>
  typeof given === 'string' && given in BACKGROUND_WAITS ? BACKGROUND_WAITS[given] : BACKGROUND_WAITS['15 min']

export const settingsOf = (file: SettingsFile): Settings => ({
  order: file.order === 'newest' ? 'newest' : 'oldest',
  tidy: file.tidy === 'on',
  afterAnswer: file.afterAnswer === 'plan' ? 'plan' : file.afterAnswer === 'run all' ? 'run all' : 'wait',
  planModel: file.planModel === 'outside' ? 'outside' : 'session',
  newQueues: file.newQueues === 'local' ? 'local' : 'global',
  backgroundWait: backgroundWaitOf(file.backgroundWait),
})

// Who asked for a hand-over: a command answers with the whole text, while the end of
// Copilot's answer says one line in a toast.
export type Asker = 'command' | 'answer'

export type ToolOutput = { text: string; turnId: string | undefined; isError: boolean }

export type Session = {
  // The names the model finds the two plan tools under.
  planTool: string
  waitTool: string
  // The current turn, or the last one: it is not cleared when a turn ends.
  turnId?: string
  isOwnTurn: boolean
  // Only an entry queued while a turn is in flight was made "while Copilot worked on" it.
  isRunning: boolean
  lastTask?: string
  // The last tool output of the turn: an error stays over a later success.
  lastOutput?: ToolOutput
  // In the turn turnId names: what the listing shows a running step as doing now.
  lastTool?: { turnId: string | undefined; text: string }
  // Held until the turn it starts is bound to the step, which is what takes the answer up.
  // isTold: it went with the step's own words, which tell Copilot its reply ends the step.
  answer?: { text: string; isTold: boolean }
  // Held the same way; the turn it starts is the step's, and that turn's end ends the step.
  notice?: string
  // What /aside plan handed over, the items numbered as the planning prompt numbered them. A
  // reload loses it, and the take then waits for /aside undo. isAdding: a second hand-over
  // before this turn ends would save over the steps this one adds.
  planning?: { items: Entry[]; turnId?: string; isSaved: boolean; isAdding: boolean }
  // Whether the planner outside the conversation is working: one at a time, so a second plan
  // never saves over the first one's.
  isPlanning?: true
  // The entries being tidied now: a planner waits for them, or it would plan an entry under
  // the text it had before.
  tidies: Set<Promise<void>>
  // The prompts of steps with a title an earlier release cut, sent to be named in this process.
  namedOld: Set<string>
  // What this process saw start and not end: how a step's turn, or its work, is known dead.
  openTurns: Set<string>
  ownWork: Set<string>
  // The id each background agent was given, by the name it was started under, which is all its
  // notification says of it.
  agentIds: Map<string, string>
  clipboard: ClipboardState
}

export type Context = { settings: Settings; session: Session }

// Made each time the extension loads; nothing in it has to outlast a reload.
export const createContext = (file: SettingsFile): Context => ({
  settings: settingsOf(file),
  session: {
    planTool: 'aside_plan',
    waitTool: 'aside_wait',
    isOwnTurn: false,
    isRunning: false,
    openTurns: new Set(),
    ownWork: new Set(),
    agentIds: new Map(),
    tidies: new Set(),
    namedOld: new Set(),
    clipboard: {},
  },
})

// The task an entry queued now belongs to: none at an idle prompt.
export const currentTask = (ctx: Context) => (ctx.session.isRunning ? ctx.session.lastTask : undefined)

export const currentOutput = (ctx: Context) => {
  const { lastOutput, turnId } = ctx.session

  return lastOutput && lastOutput.turnId === turnId ? lastOutput.text : undefined
}
