import { afterEach, expect, test } from 'vitest'

import { cleanup, until, world } from './world'

afterEach(cleanup)

test('a queued entry never reaches Copilot and says so in the reason', async () => {
  const w = await world()

  expect(await w.type('+ first idea')).toEqual({ blocked: 'queued "first idea" · 1 waiting', context: undefined })
  expect(await w.type('+ second idea')).toEqual({ blocked: 'queued "second idea" · 2 waiting', context: undefined })
  expect(await w.aside()).toBe(['2 ideas waiting', '', '  1  idea  first idea', '  2  idea  second idea'].join('\n'))
  expect(await w.band()).toBe('aside: 2 ideas')
  expect(w.sent).toEqual([])
})

test('a message without the mark goes to Copilot as it is', async () => {
  const w = await world()

  expect(await w.type('fix the build')).toEqual({ blocked: undefined, context: undefined })
  expect(await w.aside()).toBe('The queue is empty.')
})

test('what a sub-agent is told is never queued', async () => {
  const w = await world()

  const out = await w.ext.hooks.onUserPromptSubmitted?.({ ...w.hook, agentId: 'agent-1', prompt: '+ not mine' }, { sessionId: 's' })

  expect(out).toBeUndefined()
  expect(await w.aside()).toBe('The queue is empty.')
})

test('an entry sent for rework comes back from the dialog as the entry', async () => {
  const w = await world({ edited: '+ edited idea' })
  await w.type('+ one')

  expect(await w.aside('edit 1')).toBe('queued "edited idea" · 1 waiting')
  expect(w.dialogs).toEqual(['aside: rework entry 1: + one'])
  expect(await w.aside()).toBe(['1 idea waiting', '', '  1  idea  edited idea'].join('\n'))
})

test('a session without a dialog says so and leaves the entry as it was', async () => {
  const w = await world({ canEdit: false })
  await w.type('+ one')

  expect(await w.aside('edit 1')).toBe('This terminal has no dialog to edit in; /aside run N sends an entry as it is.')
  expect(await w.aside()).toBe(['1 idea waiting', '', '  1  idea  one'].join('\n'))
})

test('tidying asks the session model once the entry is stored and keeps its answer', async () => {
  const w = await world({ answer: '<note>Please add a line to the README.</note>' })
  expect(await w.aside('config tidy on')).toBe('tidy is on now.')

  expect(await w.type('+ pls add a line to readme')).toEqual({ blocked: 'queued "pls add a line to readme" · 1 waiting', context: undefined })

  await until(async () => (await w.aside()).includes('Please add'), 'the tidied entry')
  expect(await w.aside()).toBe(['1 idea waiting', '', '  1  idea  Please add a line to the README.'].join('\n'))
  expect(w.asked).toHaveLength(1)
})
