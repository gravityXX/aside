// The adapter's own edges: the store's files, the output of the programs it runs, and the
// events of a turn that Copilot carries on after an error.

import { readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { afterEach, expect, test } from 'vitest'

import { cleanup, world } from './world'

afterEach(cleanup)

test('a queue file that cannot be read is refused, never written over with the new entry alone', async () => {
  const w = await world()
  await w.type('+ first idea')
  const dir = join(w.home, 'store')
  const [name] = await readdir(dir)
  await writeFile(join(dir, name!), '{ broken', 'utf8')

  expect((await w.type('+ second idea')).blocked).toContain('Could not queue this entry')
  expect(await w.ext.$.fs.read(join(dir, name!))).toBe('{ broken')
})

test('a letter cut in two between chunks of a program\'s output comes through whole', async () => {
  const w = await world()
  const script = "process.stdout.write(Buffer.from([0xc5])); setTimeout(() => process.stdout.write(Buffer.from([0xbc])), 100)"

  expect((await w.ext.$.process.run([process.execPath, '-e', script])).stdout).toBe('ż')
})

test('a step that answers after an error Copilot recovered from ends as done, and one that does not stops the run', async () => {
  const w = await world()
  await w.planned(2)
  await w.aside('run all')
  await w.deliver()
  await w.emit('session.error', { errorType: 'rate_limit', message: 'slow down' })
  await w.answer('Done.\n\nResult: did one')
  expect(await w.deliver()).toContain('Do two.')

  await w.emit('session.error', { errorType: 'query', message: 'gone' })
  await w.emit('assistant.idle')
  expect(w.toasts().at(-1)).toContain('Plan stopped: step 2 did not finish')
})

test('ideas only in queues every project sees put no line on the status bar', async () => {
  const w = await world()
  await w.type('+g a')
  await w.type('+@work b')
  expect(await w.band()).toBe('')

  await w.type('+ c')
  expect(await w.band()).toBe('aside: 1 idea, 2 in other queues')

  await w.aside('remove 1')
  await w.aside('q work local')
  expect(await w.band()).toBe('aside: 2 in other queues')
})
