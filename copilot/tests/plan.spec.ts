import { afterEach, expect, test } from 'vitest'

import { cleanup, world } from './world'

afterEach(cleanup)

const ORGANIZE = [
  'My queue, collected while you were working, oldest first.',
  '',
  'Ideas:',
  '1. first idea',
  '2. second idea',
  '',
  'Organize all of it, and only organize it: do none of it and answer none of it yet. Use no tool but the aside_plan tool, so read nothing, run nothing and change nothing.',
  '- merge related items into one step and keep unrelated ones apart; a question is an item like any other, answered when its step runs;',
  '- order the steps so whatever the rest depends on comes first, and say why in a few words;',
  '- for each step, write a prompt I could send you as it is; it must stand on its own, file paths included;',
  '- leave items that look done, contradictory or unclear out of the steps: pass each to the tool as unclear, with its number and your question, and they go back to my queue;',
  '- when a step handles a comment that is a <!-- --> tag in a file, the step removes that tag.',
  'Then save the steps with the aside_plan tool and stop: I see the saved plan and run it with /aside run all (in order), /aside run (the next step) or /aside run N.',
  '',
  '(Composed by the aside extension from my queued notes, not typed by me as a message.)',
].join('\n')

const FIRST_STEP = [
  'Do one.',
  '',
  '(Step 1 of 2 of the queue plan, "One", sent by the aside extension.',
  'Plan: 1 One (this one) · 2 Two (to do).',
  'Do this step only, not the work of the steps after it; the next one is sent when you answer. If it is done already, say so.',
  'If you need my answer first, or something blocks this step, call the aside_wait tool and stop.',
  'End your reply with one line that starts "Result: " and says in at most 15 plain words what is now different for me, and what is still open if anything is; I read that line under the step in the plan rather than your reply, so leave file names, code, identifiers and backticks out of it.)',
].join('\n')

const LAST_STEP = [
  'Do two.',
  '',
  '(Step 2 of 2 of the queue plan, "Two", sent by the aside extension.',
  'Plan: 1 One (done) · 2 Two (this one).',
  'Do this step only; it is the last one of this run. If it is done already, say so.',
  'What the steps done said:',
  '1 One: one done',
  'Write the "Result: " line for this step, then end your reply with "## Summary of the run": one line per step of the plan on what was done, then what is still open (questions, anything paused, skipped or blocked), then what to do next.',
  'If you need my answer first, or something blocks this step, call the aside_wait tool and stop. Then end your reply with the "Result: " line and no summary yet: the summary comes once the step is done.',
  'If you leave work running in the background, write no summary yet either: it comes once that work is done.)',
].join('\n')

test('handing the queue over asks Copilot to organize it, and the plan it saves is listed', async () => {
  const w = await world()
  await w.type('+ first idea')
  await w.type('+ second idea')

  expect(await w.aside('plan')).toBe('Organizing 2 ideas.')
  expect(await w.deliver()).toBe(ORGANIZE)
  await w.callTool('aside_plan', { steps: [{ title: 'One', prompt: 'Do one.' }, { title: 'Two', prompt: 'Do two.' }] })
  await w.answer('Saved.')

  expect(await w.aside()).toBe(['The queue is empty.', '', 'Plan: 2 of 2 steps to do (/aside run)', '', '  1  to do  One', '  2  to do  Two'].join('\n'))
  expect(await w.band()).toBe('aside: plan ▱▱ 0/2')
})

test('a run sends each step when the one before has answered, and the last asks for the summary', async () => {
  const w = await world()
  await w.planned()

  expect(await w.aside('run all')).toBe('Running the plan: 2 steps, from step 1. /aside stop stops after the current one.')
  expect(await w.deliver()).toBe(FIRST_STEP)
  expect(await w.band()).toBe('aside: plan ▱▱ 0/2 · step 1 running')
  await w.answer('Did one.\nResult: one done')
  expect(await w.deliver()).toBe(LAST_STEP)
  await w.answer('Did two.\nResult: two done')

  expect(w.toasts()).toEqual(['Step 1 done; step 2 runs now. Result: one done', 'Plan done: 2 steps'])
  expect(await w.aside()).toBe(
    ['The queue is empty.', '', 'Plan done: 2 steps', '', '  1  done  One', '           ↳ one done', '  2  done  Two', '           ↳ two done'].join('\n'),
  )
  expect(await w.band()).toBe('')
})

test('an interrupted step stops the run and goes back to to do', async () => {
  const w = await world()
  await w.planned()
  await w.aside('run')
  await w.deliver()

  await w.emit('abort', { reason: 'user_initiated' })
  await w.emit('assistant.idle', { aborted: true })

  expect(w.toasts()).toEqual(['Plan stopped: step 1 was interrupted'])
  expect(await w.aside()).toBe(['The queue is empty.', '', 'Plan: 2 of 2 steps to do (/aside run)', '', '  1  to do  One', '  2  to do  Two'].join('\n'))
})

test('an idle that says it was aborted stops the run without an abort event before it', async () => {
  const w = await world()
  await w.planned()
  await w.aside('run all')
  await w.deliver()

  await w.emit('assistant.idle', { aborted: true })

  expect(w.toasts()).toEqual(['Plan stopped: step 1 was interrupted'])
  expect(w.sent).toHaveLength(2)
})

test('a step that asks for the person keeps waiting, and their message is handed the step as context', async () => {
  const w = await world()
  await w.planned()
  await w.aside('run')
  await w.deliver()

  const told = await w.callTool('aside_wait', { question: 'Which design?' })
  await w.answer('Which design?')

  expect(told.isFailure).toBe(false)
  expect(await w.aside()).toBe(
    [
      'Plan waits at step 1 (it needs your answer), 2 of 2 steps to do (/aside continue)',
      '',
      '  1  waiting  One',
      '              ↳ Which design?',
      '  2  to do    Two',
      '',
      'The queue is empty.',
    ].join('\n'),
  )
  expect(await w.band()).toBe('aside: plan ▱▱ 0/2 · step 1 waits for you')
  const reply = await w.type('Design A')
  expect(reply.blocked).toBeUndefined()
  expect(reply.context).toContain('"One", waits for my answer')
})

test('stopping before the step has started leaves the plan as it was', async () => {
  const w = await world()
  await w.planned()
  await w.aside('run')

  expect(await w.aside('stop')).toBe('The plan stopped before step 1.')
  expect(await w.aside('stop')).toBe('Nothing is running.')
})
