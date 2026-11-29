// The entry Copilot loads: it joins the session it started this process for and hands it to
// build.ts. Nothing else is decided here, and nothing may print to stdout, which carries the
// protocol; what the person is to read goes through the session's log.

import { joinSession } from '@microsoft/copilot-sdk/extension'
import type { Session } from '@microsoft/copilot-sdk/extension'

import { buildExtension } from './build'

let session: Session | undefined

const extension = buildExtension({
  session: () => session!,
  sessionId: () => session?.sessionId ?? process.env.SESSION_ID ?? '',
  env: process.env,
  cwd: process.cwd(),
})

session = await joinSession({ tools: extension.tools, commands: extension.commands, hooks: extension.hooks })
session.on(extension.onEvent)
await extension.start()
