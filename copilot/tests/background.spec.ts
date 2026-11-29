import { afterEach, expect, test } from 'vitest'

import { cleanup, world } from './world'

afterEach(cleanup)

const NOTICE = '<system_notification>\nShell command "Sleep nine" (shellId: 0) has completed successfully.\n</system_notification>'

test('a step that leaves a command in the background ends when its notification arrives', async () => {
  const w = await world()
  await w.planned()
  await w.aside('run all')
  await w.deliver()
  await w.ext.hooks.onPostToolUse?.(
    {
      ...w.hook,
      toolCallId: 'call-bash',
      toolName: 'bash',
      toolArgs: { command: 'sleep 9', mode: 'async', description: 'Sleep nine' },
      toolResult: { textResultForLlm: 'Started shell (shellId: 0)', resultType: 'success' },
    },
    { sessionId: 's' },
  )
  await w.answer('Started it.\nResult: started')

  expect(await w.aside()).toBe(
    ['Plan: 2 of 2 steps to do (/aside run)', '', '  1  running  One', '              ↳ in the background: Sleep nine', '  2  to do    Two', '', 'The queue is empty.'].join('\n'),
  )
  expect(await w.band()).toBe('aside: plan ▱▱ 0/2 · step 1 running in the background')
  expect(w.sent.at(-1)).toContain('Do one.')

  const reply = await w.type(NOTICE)
  expect(reply.blocked).toBeUndefined()
  expect(reply.context).toContain('this notification ends work in the background of step 1 of 2')
  await w.answer('Finished.\nResult: finished')

  expect(await w.deliver()).toContain('Do two.')
  expect(w.toasts()).toEqual([
    'Step 1 goes on in the background (Sleep nine); it ends once that work is done and Copilot has answered it, or /aside continue ends it now.',
    'Step 1 done; step 2 runs now. Result: finished',
  ])
})

test('what a sub-agent runs in the background is not the step\'s', async () => {
  const w = await world()
  await w.planned()
  await w.aside('run')
  await w.deliver()

  await w.ext.hooks.onPostToolUse?.(
    {
      ...w.hook,
      agentId: 'agent-1',
      toolCallId: 'call-bash',
      toolName: 'bash',
      toolArgs: { command: 'sleep 9', mode: 'async', description: 'Sleep nine' },
      toolResult: { textResultForLlm: 'Started shell (shellId: 0)', resultType: 'success' },
    },
    { sessionId: 's' },
  )
  await w.answer('Done.\nResult: done')

  expect(w.toasts()).toEqual(['Step 1 done'])
})
