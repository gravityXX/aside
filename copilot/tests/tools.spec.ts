import { afterEach, expect, test } from 'vitest'

import { cleanup, STEPS, world } from './world'

afterEach(cleanup)

const SEEN = [
  'The user sees this plan listed in the terminal, so do not list its steps again.',
  'Say in a line or two why they come in this order, and ask your question about each item left out, if any.',
  '/aside run all runs the steps in order; /aside run runs the next one, /aside run N that one.',
].join(' ')

test('the plan tool refuses steps that are not titles with prompts, and says what it takes', async () => {
  const w = await world()

  expect(await w.callTool('aside_plan', { steps: [] })).toEqual({
    text: 'steps must be a non-empty list of { title, prompt }, each prompt non-empty',
    isFailure: true,
  })
  expect(await w.callTool('aside_plan', { steps: [{ title: 'One' }] })).toEqual({
    text: 'steps must be a non-empty list of { title, prompt }, each prompt non-empty',
    isFailure: true,
  })
  expect(await w.aside()).toBe('The queue is empty.')
})

test('an item left out of the plan goes back to the queue with its question', async () => {
  const w = await world()
  await w.type('+ a')
  await w.type('+ b')
  await w.aside('plan')
  await w.deliver()

  const saved = await w.callTool('aside_plan', { steps: STEPS.slice(0, 1), unclear: [{ item: 2, question: 'Which b?' }] })

  expect(saved.isFailure).toBe(false)
  expect(saved.text).toBe(
    ['Plan: 1 of 1 step to do (/aside run)', '', '  1  to do  One', '', 'Not in the plan, back in the queue', '', '  ·  idea  b', '           ↳ Which b?', '', SEEN].join('\n'),
  )
  expect(await w.aside()).toBe(['1 idea waiting', '', '  1  idea  b', '', 'Plan: 1 of 1 step to do (/aside run)', '', '  1  to do  One'].join('\n'))
})
