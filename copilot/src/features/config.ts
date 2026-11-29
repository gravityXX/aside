// /aside config: the settings, shown with the words each takes and changed one at a time. A
// change is written to the file and takes hold at once, in the context the features read.

import { SETTING_DEFAULTS, SETTING_WORDS, settingsOf } from '../context'
import type { Context, SettingName, SettingsFile } from '../context'
import type { Kit } from '../kit'

const ABOUT: Record<SettingName, string> = {
  order: 'which entries come first in the queue',
  tidy: 'have the session model tidy the wording of each typed entry',
  afterAnswer: 'what aside does when Copilot finishes answering',
  planModel: 'organize the queue in the conversation, or in a question outside it',
  newQueues: 'whether a queue made by its first idea is for every project or this one',
  backgroundWait: 'how long a step may wait on background work before the run goes on',
}

const NAMES = Object.keys(SETTING_WORDS) as SettingName[]

// A word that names a setting, so "/aside config the router" is an idea and not a bad setting.
export const isSettingName = (word: string) => NAMES.some(one => one.toLowerCase() === word.toLowerCase())

const wordOf = (file: SettingsFile, name: SettingName) => {
  const given = file[name]

  return given !== undefined && (SETTING_WORDS[name] as readonly string[]).includes(given) ? given : SETTING_DEFAULTS[name]
}

function describeSettings(file: SettingsFile) {
  return NAMES.map(name => `${name}: ${wordOf(file, name)}  (${SETTING_WORDS[name].join(' | ')}) - ${ABOUT[name]}`).join('\n')
}

export async function runConfig($: Kit, ctx: Context, args: readonly string[]) {
  const file = await $.settings.read()
  const [given, ...rest] = args
  if (given === undefined) {
    return `${describeSettings(file)}\n\nChange one with /aside config NAME WORD.`
  }
  const name = NAMES.find(one => one.toLowerCase() === given.toLowerCase())
  if (name === undefined) {
    return `No setting called "${given}". The settings are ${NAMES.join(', ')}.`
  }
  const word = rest.join(' ').toLowerCase()
  const words: readonly string[] = SETTING_WORDS[name]
  if (!words.includes(word)) {
    return `${name} takes ${words.join(', ')}; it is ${wordOf(file, name)} now.`
  }
  const changed = { ...file, [name]: word }
  await $.settings.write(changed)
  ctx.settings = settingsOf(changed)

  return `${name} is ${word} now.`
}
