// The project's own queue: its listing, and the commands on its entries. The queues no project
// owns are in `global`. Nothing here holds the queue's key: only io/queue.ts writes it (2.9).

import type { Entry } from '../../types'
import type { Context } from '../context'
import { findTags, inOrder, isSameEntry } from '../core/entries'
import { describeCount, isExportText, listedText, listingMarkdown, listingText, planSection, queueSection, tagsSection } from '../core/listing'
import { isWaiting, turnOf } from '../core/step'
import type { ListingSection } from '../core/listing'
import { popPrompt } from '../core/prompts'
import { askPlaces, askTwoPlaces, canonicalPath, formatCount, isAbsolutePath, isPlace, isWindowsPath, relativePath, shortenText } from '../core/text'
import { resolveFile, tryReadFile, writeExport } from '../io/host'
import { bringBackTake, changeQueue, readQueue, takeCleared } from '../io/queue'
import type { QueueChange } from '../io/queue'
import { loadPlan, loadTagIds, projectKeys, readTrackedFiles, refreshBand, saveEditing, tagId, trackFile } from '../io/store'
import type { Kit } from '../kit'
import { sendTyped } from './capture'

// The <!-- ? --> tags in the session's markdown files, as entries of their own; `onlyNew`
// leaves out those an earlier /aside already handed over.
export async function tagsInFiles($: Kit, onlyNew = false): Promise<Entry[]> {
  const { handed } = await projectKeys($)
  const old = new Set(onlyNew ? await loadTagIds($, handed) : [])
  const found: Entry[] = []
  for (const file of await readTrackedFiles($)) {
    const source = await tryReadFile($, file)
    for (const tag of source === undefined ? [] : findTags(source)) {
      const entry: Entry = { text: tag.text, at: 0, kind: tag.kind, file, line: tag.line, isTag: true, ...(tag.quote ? { quote: tag.quote } : {}) }
      if (!old.has(tagId(entry))) found.push(entry)
    }
  }

  return found
}

// What /aside shows: the queue, the tags in files and the plan, with what each section holds.
// While a run goes on, a step running, waiting or paused after, the plan comes first, so what
// happens now is at the top however long the queue is.
async function loadListing($: Kit, ctx: Context) {
  const { root, plan: planKey, handed } = await projectKeys($)
  const list = await readQueue($, ctx.settings.order)
  const tags = await tagsInFiles($)
  const handedOver = new Set(await loadTagIds($, handed))
  const plan = await loadPlan($, planKey)
  const { lastTool } = ctx.session
  // A turn's id names one turn of one process: the step running in it is this session's. A step
  // with no turn of its own running matches no tool, whatever the last one's turn was.
  const doingTurn = plan.active === undefined ? undefined : turnOf(plan.active)
  const isDoing = doingTurn !== undefined && doingTurn === lastTool?.turnId
  const steps = planSection(plan, await $.clock.now(), isDoing ? lastTool.text : undefined)
  const queued = [queueSection(list, root), ...(tags.length > 0 ? [tagsSection(tags, root, tag => handedOver.has(tagId(tag)))] : [])]
  const isRunGoing = plan.active !== undefined || plan.paused !== undefined
  const sections = steps === null ? queued : isRunGoing ? [steps, ...queued] : [...queued, steps]

  return { root, list, tags, plan, sections }
}

export async function currentListing($: Kit, ctx: Context): Promise<ListingSection[]> {
  return (await loadListing($, ctx)).sections
}

// Words joined as a sentence lists them: "a, b and c".
const joinWords = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`)

// Why a FILE for /aside export would not land where its name says, if it would not: a home
// folder or a variable nobody expands, or a path spelled for another system.
const exportNameProblem = (name: string, root: string): string | undefined => {
  if (/^(?:~|\$|%[^%]+%)/.test(name)) {
    return 'Name a file in the project or by its full path, as ~, $HOME and %USERPROFILE% are not expanded: /aside export notes/queue.md'
  }
  if (!isWindowsPath(root)) {
    return isWindowsPath(name) || name.includes('\\') ? `${name} is spelled as on Windows; name the file as this system does, such as notes/queue.md.` : undefined
  }
  // On Windows a path with no drive starts at the drive's root, and any other ":" names a
  // stream inside a file.
  const isUnplaced = /^[\\/](?![\\/])/.test(name) || name.replace(/^[A-Za-z]:(?=[\\/])/, '').includes(':')

  return isUnplaced ? `${name} is not a full Windows path; name the file in the project or with its drive, such as C:\\notes\\queue.md.` : undefined
}

// Writes what /aside shows to a Markdown file in the project, aside.md unless named: over an
// earlier export, never over another file. The queue stays as it is.
export async function exportListing($: Kit, ctx: Context, name: string): Promise<string> {
  const { root, list, tags, plan, sections } = await loadListing($, ctx)
  if (list.length === 0 && tags.length === 0 && plan.steps.length === 0) {
    return 'Nothing to export: the queue is empty.'
  }
  const problem = exportNameProblem(name, root)
  if (problem) {
    return problem
  }
  const named = canonicalPath(name || 'aside.md', root)
  const path = isAbsolutePath(named) ? named : canonicalPath(`${root}/${named}`)
  const shown = relativePath(path, root)
  // In UTC: the clock gives the moment, not the person's time zone.
  const made = new Date(await $.clock.now()).toISOString().slice(0, 16).replace('T', ' ')
  const wrote = await writeExport($, path, listingMarkdown(sections, `${made} UTC`))
  if (!wrote.isWritten) {
    return 'isForeign' in wrote ? `${shown} is not an aside export; name another file: /aside export FILE` : `Could not write ${shown}: ${wrote.reason}.`
  }
  const what = [describeCount(list), tags.length > 0 ? formatCount(tags.length, 'tag') : '', plan.steps.length > 0 ? `the plan of ${formatCount(plan.steps.length, 'step')}` : '']

  return `Exported ${joinWords(what.filter(Boolean))} to ${shown}.`
}

// /aside alone: the queue, the tags and the plan as text.
export async function showListing($: Kit, ctx: Context): Promise<string> {
  return listedText({ sections: await currentListing($, ctx) })
}

// Changes the queue as /aside shows it, in its turn on the queue's chain (2.9): `change` gets
// the list as it is stored by then, numbered as /aside numbers it, so a tidy reply or an entry
// typed meanwhile is neither stored over nor taken for the one shown. What it makes of the list
// goes back in the order the store keeps, oldest first.
function changeShownQueue<T>($: Kit, ctx: Context, change: (list: Entry[]) => QueueChange<T> | Promise<QueueChange<T>>): Promise<T> {
  return changeQueue($, async stored => {
    const made = await change(inOrder(stored, ctx.settings.order))

    return made.list === undefined ? made : { ...made, list: inOrder(made.list, ctx.settings.order) }
  })
}

// Takes entry `n` out of the queue through a dialog that holds its text to rework: what the
// person accepts is what `into` made of the entry, changed or not. The queue is held only to take
// the entry out, not while the dialog is open, so the entry taken is found again by what it is
// and not by its place. `into` says what goes in the dialog and what is written along with the
// queue once it is stored, such as the record of where an entry out for /aside edit stood, which
// is there before a message sent right after. What was accepted goes the way a typed message
// does: queued when it is an entry, sent to Copilot when it is not.
async function takeThroughDialog(
  $: Kit,
  ctx: Context,
  n: number,
  shown: string,
  into: (entry: Entry) => { typed: string; title: string; afterSave?: (at: number) => Promise<unknown> },
): Promise<string> {
  if (!$.prompt.canEdit()) {
    return 'This terminal has no dialog to edit in; /aside run N sends an entry as it is.'
  }
  const list = await readQueue($, ctx.settings.order)
  if (list.length === 0) {
    return 'The queue is empty.'
  }
  if (!isPlace(n, list.length)) {
    return askPlaces(1, list.length, 'number', shown)
  }
  const entry = list[n - 1]!
  const { typed, title, afterSave } = into(entry)
  const edited = await $.prompt.edit({ text: typed, title })
  if (!edited.isFilled || edited.text.trim() === '') {
    return 'Nothing was sent; the entry stays in the queue.'
  }
  const was = await changeShownQueue($, ctx, async current => {
    const at = current.findIndex(one => isSameEntry(one, entry))

    return at < 0
      ? { value: undefined }
      : { list: current.filter((_entry, i) => i !== at), value: at, ...(afterSave ? { afterSave: () => afterSave(at) } : {}) }
  })
  if (was === undefined) {
    return 'The entry left the queue meanwhile; nothing was changed.'
  }
  await refreshBand($)

  return sendTyped($, ctx, edited.text)
}

// The entry reworked in a dialog as it was typed: it goes back to the place it had, still
// pointing where it did.
export async function editEntry($: Kit, ctx: Context, n: number): Promise<string> {
  const keys = await projectKeys($)

  return takeThroughDialog($, ctx, n, '/aside list', entry => ({
    typed: entry.raw ?? `+ ${entry.text}`,
    title: `aside: rework entry ${n}`,
    afterSave: at => saveEditing($, keys.editing, { index: at, idea: entry }),
  }))
}

export async function moveEntry($: Kit, ctx: Context, from: number, to: number): Promise<string> {
  const { root } = await projectKeys($)

  return changeShownQueue($, ctx, list => {
    if (list.length < 2) {
      return { value: 'Nothing to move.' }
    }
    if (!isPlace(from, list.length) || !isPlace(to, list.length)) {
      return { value: askTwoPlaces(list.length) }
    }
    const [entry] = list.splice(from - 1, 1)
    list.splice(to - 1, 0, entry!)

    return { list, value: listingText([queueSection(list, root)]) }
  })
}

// The first entry, or entry `n`, taken out of the queue into a dialog, ready to send: no
// "+" in front, a comment with what it is about.
export async function popEntry($: Kit, ctx: Context, n?: number): Promise<string> {
  const { root } = await projectKeys($)

  return takeThroughDialog($, ctx, n ?? 1, '/aside', entry => ({
    typed: popPrompt(entry, root),
    title: `aside: send entry ${n ?? 1}`,
  }))
}

// Removes the entries at places `numbers`, all of them or none when one is out of range.
export async function removeEntries($: Kit, ctx: Context, numbers: readonly number[]): Promise<string> {
  const gone = await changeShownQueue<string | Entry[]>($, ctx, list => {
    if (list.length === 0) {
      return { value: 'The queue is empty.' }
    }
    if (!numbers.every(n => isPlace(n, list.length))) {
      return { value: askPlaces(numbers.length, list.length, 'number', '/aside list') }
    }
    const places = new Set(numbers)

    return { list: list.filter((_entry, i) => !places.has(i + 1)), value: list.filter((_entry, i) => places.has(i + 1)) }
  })
  if (typeof gone === 'string') {
    return gone
  }
  await refreshBand($)

  return gone.length === 1 ? `Removed: ${gone[0]!.text}` : `Removed ${formatCount(gone.length, 'entry')}: ${gone.map(entry => shortenText(entry.text, 40)).join('; ')}`
}

export async function clearQueue($: Kit): Promise<string> {
  const stored = await takeCleared($)
  if (stored.length === 0) {
    return 'The queue is already empty.'
  }
  await refreshBand($)

  return `Cleared ${stored.length} entries. /aside undo brings them back.`
}

// Brings back what plan, run or clear took, unless a step of the plan is running in this
// session, or waits for the person in any, so nothing is done twice.
export async function restoreTaken($: Kit): Promise<string> {
  const keys = await projectKeys($)
  const running = (await loadPlan($, keys.plan)).active
  if (running && (isWaiting(running) || running.sessionId === (await $.session.id()))) {
    const state = isWaiting(running) ? (running.is === 'answered' ? 'waits for your answer again or /aside continue' : 'waits for your answer') : 'is running'
    return `Step ${running.step + 1} of the plan ${state}; /aside stop first, so nothing is done twice.`
  }
  const { entries, tagIds } = await bringBackTake($)
  if (entries.length === 0 && tagIds.length === 0) {
    return 'Nothing to bring back.'
  }
  const now = await refreshBand($, (await tagsInFiles($, true)).length)
  const back = [entries.length > 0 ? formatCount(entries.length, 'entry') : '', tagIds.length > 0 ? formatCount(tagIds.length, 'tag') : '']

  return `Brought back ${back.filter(Boolean).join(' and ')}, ${now.ideas + now.comments + now.tags} waiting.`
}

// Adds a file Copilot did not write in this session to the files whose tags /aside reads.
export async function scanFile($: Kit, name: string): Promise<string> {
  if (name === '') {
    return 'Name a file: /aside scan docs/report.md'
  }
  const { root } = await projectKeys($)
  const file = await resolveFile($, name, root, await readTrackedFiles($))
  const source = await tryReadFile($, file)
  if (source === undefined) {
    return `Cannot read ${name}.`
  }
  if (isExportText(source)) {
    return `${relativePath(file, root)} is an aside export; its tags are read from the files it lists.`
  }
  await trackFile($, file)
  const found = findTags(source).length
  await refreshBand($, (await tagsInFiles($, true)).length)

  return `${relativePath(file, root)}: ${formatCount(found, 'tag')}; /aside includes the file from now on.`
}
