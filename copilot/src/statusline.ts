// The status bar line: Copilot runs this with the session's status as JSON on stdin (its
// session_id says which session), and the line prints as a row of the bar. The extension keeps
// that session's line in a file (copilot.ts), so all this does is print it.

import { readFile } from 'node:fs/promises'

import { bandPath } from './copilot'
import { asideHome } from './store'

async function main() {
  let input = ''
  for await (const chunk of process.stdin) input += String(chunk)
  const sessionId: unknown = (JSON.parse(input) as { session_id?: unknown }).session_id
  if (typeof sessionId !== 'string' || !/^[\w-]+$/.test(sessionId)) {
    return
  }
  const line = (await readFile(bandPath(asideHome(), sessionId), 'utf8')).trim()
  if (line !== '') process.stdout.write(`${line}\n`)
}

// A bar with nothing to show prints nothing, and never a stack.
await main().catch(() => undefined)
