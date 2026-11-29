// A fake Copilot session under the real extension: the hooks, events, tools and command are
// driven as Copilot drives them, over a temporary folder for the project and the store. Only
// the session is faked; every file the extension reads or writes is its own.

import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Session, SessionEvent } from '@microsoft/copilot-sdk/extension'

import { buildExtension } from '../src/build'
import { bandPath } from '../src/copilot'
import { bandLine } from '../src/core/band'

const made: string[] = []

export async function cleanup() {
  await Promise.all(made.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
}

// Polls until the check holds: the extension sends a step's prompt from a timer, as Copilot's own
// calls leave no other moment to wait for.
export async function until(check: () => boolean | Promise<boolean>, what = 'the condition') {
  for (let waited = 0; waited < 3000; waited += 10) {
    if (await check()) {
      return
    }
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  throw new Error(`timed out waiting for ${what}`)
}

export type Said = { text: string; isEphemeral: boolean }

export async function world(options: { canEdit?: boolean; edited?: string | null; answer?: string } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'aside-test-'))
  made.push(dir)
  const root = join(dir, 'project')
  const home = join(dir, 'home')
  await mkdir(root)
  const sessionId = 'session-1'
  const said: Said[] = []
  const sent: string[] = []
  const asked: string[] = []
  const handlers: Array<(event: SessionEvent) => void> = []
  const dialogs: string[] = []

  const session: Session = {
    sessionId,
    workspacePath: undefined,
    capabilities: { ui: { elicitation: options.canEdit ?? true } },
    ui: {
      input: async (message, init) => {
        dialogs.push(`${message}: ${init?.default ?? ''}`)

        return options.edited === undefined ? (init?.default ?? null) : options.edited
      },
    },
    rpc: {
      ui: {
        ephemeralQuery: async ({ question }) => {
          asked.push(question)

          return { answer: options.answer ?? '' }
        },
      },
    },
    log: async (text, init) => {
      said.push({ text, isEphemeral: init?.ephemeral === true })
    },
    send: async ({ prompt }) => {
      sent.push(prompt)

      return `message-${sent.length}`
    },
    abort: async () => undefined,
    on: handler => {
      handlers.push(handler)

      return () => undefined
    },
  }
  const ext = buildExtension({ session: () => session, sessionId: () => sessionId, env: { ASIDE_HOME: home }, cwd: root })
  session.on(ext.onEvent)
  await ext.start()

  const hook = { sessionId, workingDirectory: root }
  const lines = () => said.filter(one => !one.isEphemeral).map(one => one.text)
  const toasts = () => said.filter(one => one.isEphemeral).map(one => one.text)

  // What the person types: the hook answers with a reason when it keeps the prompt from Copilot.
  const type = async (prompt: string) => {
    const out = await ext.hooks.onUserPromptSubmitted?.({ ...hook, prompt }, { sessionId })
    const answer = out ?? {}

    return { blocked: answer.decision === 'block' ? answer.reason : undefined, context: answer.additionalContext }
  }
  // A slash command's text: what it logged while it ran.
  const aside = async (args = '') => {
    const before = lines().length
    await ext.commands.find(one => one.name === 'aside')?.handler({ sessionId, command: `/aside ${args}`, commandName: 'aside', args })

    return lines().slice(before).join('\n')
  }
  const emit = (type: string, data: Record<string, unknown> = {}, agentId?: string) => {
    ext.onEvent({ type, data, ...(agentId === undefined ? {} : { agentId }) })

    return ext.settled()
  }
  // Copilot answers and goes idle.
  const answer = async (text: string) => {
    await emit('assistant.message', { content: text })
    await emit('assistant.idle')
  }
  // The next prompt the extension sends, delivered to the hook as Copilot delivers a queued one.
  const deliver = async () => {
    const before = delivered
    await until(() => sent.length > before, 'a prompt to be sent')
    delivered = before + 1
    const prompt = sent[before] ?? ''
    await type(prompt)

    return prompt
  }
  let delivered = 0
  const callTool = async (name: string, args: unknown) => {
    const found = ext.tools.find(one => one.name === name)
    const result = await found?.handler(args, { sessionId, toolCallId: 'call-1', toolName: name })
    if (typeof result === 'string' || result === undefined) {
      return { text: result ?? '', isFailure: false }
    }

    return { text: result.textResultForLlm, isFailure: result.resultType !== 'success' }
  }
  // A plan of `count` steps from STEPS, made the way a person makes one: two ideas queued,
  // handed over, Copilot saving the steps and answering.
  const planned = async (count = 2) => {
    await type('+ first idea')
    await type('+ second idea')
    await aside('plan')
    await deliver()
    await callTool('aside_plan', { steps: STEPS.slice(0, count) })
    await answer('Saved.')
  }
  // The line the status bar prints, read from the file the status bar script reads, once the
  // write of the band the extension holds has landed.
  const band = async () => {
    const read = async () => (await readFile(bandPath(home, sessionId), 'utf8').catch(() => '')).trim()
    const want = bandLine(await ext.$.atoms.band())
    await until(async () => (await read()) === want, 'the band file')

    return want
  }

  return { ext, root, home, sent, asked, dialogs, lines, toasts, type, aside, emit, answer, deliver, callTool, planned, band, hook }
}

export const STEPS = [
  { title: 'One', prompt: 'Do one.' },
  { title: 'Two', prompt: 'Do two.' },
  { title: 'Three', prompt: 'Do three.' },
]

export const REPORT = [
  '# Report', //                                      1
  '', //                                              2
  '## Results', //                                    3
  '', //                                              4
  'Revenue **grew by 12%** in the third quarter, mostly', // 5
  'thanks to [the new pricing](https://example.com/p).', //  6
  '', //                                              7
  '1. Costs stayed flat across all regions.', //      8
  '<!-- ? is this the same for Poland -->', //        9
  '', //                                              10
  '## Źródła danych', //                              11
  '```', //                                           12
  '## not a heading', //                              13
  '```', //                                           14
].join('\n')

export const REPORT_PATH = '/proj/docs/report.md'
