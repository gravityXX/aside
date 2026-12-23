// What Copilot's extension API is made to say to the features: the hooks, the events, the two
// tools and the /aside command, each handing its call on to the module that does the work. A
// session is passed in, so a test builds this over a fake one and drives it as Copilot would.

import type { CommandDefinition, Hooks, Session, SessionEvent, Tool, ToolResultObject } from '@microsoft/copilot-sdk/extension'

import { createContext, settingsOf } from './context'
import { isOwnPrompt } from './core/prompts'
import { serial } from './core/serial'
import { describeError } from './core/text'
import { kitOf } from './copilot'
import type { ToolCall } from './events'
import { noteBackgroundEnd, noteBackgroundWork, readNotice } from './features/background'
import { queueTyped, rememberMarkdownFile, rememberToolOutput, rememberToolStart } from './features/capture'
import { asideFailed, runAside } from './features/commands'
import { onTurnEnd, onTurnStart } from './features/plan'
import { PLAN_TOOL, WAIT_TOOL, pausePlanFromTool, savePlanFromTool, toolFailed } from './features/plantool'
import type { ToolAnswer } from './features/plantool'
import { endSessionSteps, noteStepAnswer } from './features/steps'
import { refreshBand } from './io/store'
import { asideHome } from './store'

export type Deps = {
  session: () => Session
  sessionId: () => string
  env: NodeJS.ProcessEnv
  cwd: string
}

// A turn of the main agent as this process sees it: opened by a prompt, closed by the main agent
// going idle.
type Turn = { id: string; at: number; isAborted: boolean; isFailed: boolean; answer?: string }

const NOTICE_START = '<system_notification>'

// Copilot hands a tool's arguments over as an object, or as the JSON text of one.
const argsOf = (value: unknown): Record<string, unknown> => {
  if (typeof value === 'string') {
    try {
      return argsOf(JSON.parse(value))
    } catch {
      return {}
    }
  }

  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

const resultOf = (answer: ToolAnswer): ToolResultObject => ({ textResultForLlm: answer.text, resultType: answer.isError ? 'failure' : 'success' })

export function buildExtension(deps: Deps) {
  let root = deps.cwd
  const home = asideHome(deps.env)
  const $ = kitOf({ session: deps.session, sessionId: deps.sessionId, root: () => root, home })
  const ctx = createContext({})
  // Ends and starts of turns, one at a time and in the order Copilot told them.
  const turns = serial()
  // Unique to this load, so a turn id kept in a plan by an earlier load never equals a new one.
  const boot = Date.now().toString(36)
  let counter = 0
  let turn: Turn | undefined

  const say = (text: string) => $.ui.log(text)

  const startTurn = async (text: string) => {
    counter += 1
    turn = { id: `${boot}-${counter}`, at: Date.now(), isAborted: false, isFailed: false }
    await onTurnStart($, ctx, turn.id, text)
  }

  const endTurn = () =>
    turns(async () => {
      const open = turn
      if (open === undefined) {
        return
      }
      turn = undefined
      await onTurnEnd($, ctx, {
        turnId: open.id,
        reason: open.isAborted ? 'aborted' : open.isFailed ? 'error' : 'answer',
        durationMs: Date.now() - open.at,
        ...(open.answer === undefined ? {} : { answer: open.answer }),
      })
    }).catch((error: unknown) => say(`aside: the end of a turn failed (${describeError(error)}).`))

  // A prompt of the person, a step's or a notification of finished work: what each does to the
  // plan, then the turn it starts, unless the main agent takes it into the turn it is in.
  const takePrompt = (text: string) =>
    turns(async () => {
      const isMid = ctx.session.isRunning
      const isNotice = text.startsWith(NOTICE_START)
      const notice = readNotice(text)
      let more: string | undefined
      if (notice !== undefined) more = await noteBackgroundEnd($, ctx, notice, text)
      else if (!isNotice && !isOwnPrompt(text)) more = await noteStepAnswer($, ctx, text, isMid)
      if (!isMid) await startTurn(text)

      return more
    })

  const tool = (name: string, spec: { description: string; parameters: Record<string, unknown> }, run: (args: Record<string, unknown>) => Promise<ToolAnswer>, what: string): Tool => ({
    name,
    description: spec.description,
    parameters: spec.parameters,
    skipPermission: true,
    defer: 'never',
    handler: async args => {
      try {
        return resultOf(await run(argsOf(args)))
      } catch (error) {
        return resultOf(toolFailed(what, error))
      }
    },
  })

  const tools: Tool[] = [
    tool(ctx.session.planTool, PLAN_TOOL, args => savePlanFromTool($, ctx, args), 'save the plan'),
    tool(ctx.session.waitTool, WAIT_TOOL, args => pausePlanFromTool($, ctx, args), 'pause the plan'),
  ]

  const commands: CommandDefinition[] = [
    {
      name: 'aside',
      description: 'Park ideas, comments and tags in a queue, plan them and run them (/aside help)',
      handler: async ({ args }) => {
        let said: string
        try {
          said = await runAside($, ctx, args)
        } catch (error) {
          said = asideFailed(args, error)
        }
        if (said.trim() !== '') say(said)
      },
    },
  ]

  const callOf = (input: { toolName: string; toolArgs: unknown; toolCallId?: string }, text: string, isError: boolean): ToolCall => ({
    tool: input.toolName,
    args: argsOf(input.toolArgs),
    callId: input.toolCallId ?? '',
    text,
    isError,
  })

  const afterTool = async (call: ToolCall) => {
    try {
      rememberToolOutput(ctx, call)
      await noteBackgroundWork($, ctx, call)
      await rememberMarkdownFile($, call)
    } catch (error) {
      say(`aside: could not note the ${call.tool} call (${describeError(error)}).`)
    }
  }

  const hooks: Hooks = {
    onUserPromptSubmitted: async input => {
      if (input.agentId !== undefined) {
        return undefined
      }
      root = input.workingDirectory
      const text = input.prompt
      try {
        if (!text.startsWith(NOTICE_START) && !isOwnPrompt(text)) {
          let said: string | undefined
          try {
            said = await queueTyped($, ctx, text)
          } catch (error) {
            said = `aside could not queue it (${describeError(error)}); nothing was changed. Your text was: ${text}`
          }
          if (said !== undefined) {
            return { decision: 'block', reason: said }
          }
        }
        const more = await takePrompt(text)

        return more === undefined ? undefined : { additionalContext: more }
      } catch (error) {
        say(`aside: could not follow a prompt (${describeError(error)}).`)

        return undefined
      }
    },
    onPreToolUse: input => {
      if (input.agentId === undefined) rememberToolStart(ctx, input.toolName, argsOf(input.toolArgs))
    },
    onPostToolUse: async input => {
      if (input.agentId === undefined) await afterTool(callOf(input, input.toolResult.textResultForLlm, input.toolResult.resultType !== 'success'))
    },
    onPostToolUseFailure: async input => {
      if (input.agentId === undefined) await afterTool(callOf(input, input.error, true))
    },
    onSessionEnd: async input => {
      if (input.agentId !== undefined) {
        return
      }
      await endSessionSteps($, ctx, deps.sessionId()).catch(() => undefined)
    },
  }

  // Only what the main agent does ends or marks a turn; a sub-agent's idle is not the turn's.
  const onEvent = (event: SessionEvent) => {
    if (event.agentId !== undefined) {
      return
    }
    switch (event.type) {
      case 'assistant.message': {
        const content: unknown = event.data.content
        if (turn !== undefined && typeof content === 'string' && content.trim() !== '') {
          turn.answer = content
          // Copilot goes on by itself after some errors, a rate limit it switches models for among
          // them: an answer after one means the turn did not fail in it.
          turn.isFailed = false
        }
        break
      }
      case 'abort':
        if (turn !== undefined) turn.isAborted = true
        break
      case 'session.error':
        if (turn !== undefined) turn.isFailed = true
        break
      case 'assistant.idle':
        if (turn !== undefined && event.data.aborted === true) turn.isAborted = true
        void endTurn()
        break
    }
  }

  // Once joined: the settings from their file, and the band for the status bar.
  const start = async () => {
    ctx.settings = settingsOf(await $.settings.read())
    await refreshBand($).catch(() => undefined)
  }

  // Resolves once every start and end of a turn told so far has been handled.
  const settled = () => turns(async () => undefined)

  return { ctx, $, tools, commands, hooks, onEvent, settled, start }
}
