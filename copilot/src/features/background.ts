// The work a step's turn leaves running, and the notification that ends it. build.ts calls
// these and nothing in the plan does, so this file is a leaf of its area.

import type { Context } from '../context'
import { backgroundContext, isSummingUp, stepMode } from '../core/prompts'
import { decide, writeInto } from '../core/reduce'
import { awayWork } from '../core/step'
import type { ToolCall, WorkNotice } from '../events'
import { changePlan } from '../io/plan'
import { refreshBand } from '../io/store'
import type { Kit } from '../kit'

// What Copilot says to the model when it starts work in the background: a shell by its id, an
// agent by its id.
const SHELL_ID = /shellId:\s*([^\s>)]+)/
const AGENT_ID = /agent_id:\s*([^\s.]+)/

const text = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)

// What a call left going in the background, by its result: a command that runs on its own, or
// an agent started in the background; none for any other call.
const startedWork = (call: ToolCall): { taskId: string; what: string } | undefined => {
  if (call.tool === 'bash' || call.tool === 'powershell') {
    const taskId = call.args.mode === 'async' ? SHELL_ID.exec(call.text)?.[1] : undefined

    return taskId === undefined ? undefined : { taskId, what: text(call.args.description) ?? 'a command' }
  }
  if (call.tool === 'task' && call.args.mode === 'background') {
    const taskId = AGENT_ID.exec(call.text)?.[1]

    return taskId === undefined ? undefined : { taskId, what: text(call.args.description) ?? text(call.args.name) ?? 'an agent' }
  }

  return undefined
}

// A call of the step's own turn that leaves work going in the background makes that work the
// step's: the step does not end before it does. A call that stops work lets it go at once.
export async function noteBackgroundWork($: Kit, ctx: Context, call: ToolCall) {
  if (call.tool === 'stop_bash' || call.tool === 'stop_powershell') {
    return dropStoppedWork($, ctx, text(call.args.shellId))
  }
  if (call.tool === 'stop_agent') {
    return dropStoppedWork($, ctx, text(call.args.agent_id))
  }
  const work = startedWork(call)
  if (work === undefined) {
    return
  }
  const name = text(call.args.name)
  if (call.tool === 'task' && name !== undefined) ctx.session.agentIds.set(name, work.taskId)
  const me = $.session.id()
  // The call has run: a store that fails here costs the step its wait, never the call's result.
  await changePlan($, plan => {
    const made = decide(plan, { is: 'workStarted', sessionId: me, turnId: ctx.session.turnId, callId: call.callId, ...work })
    writeInto(plan, made.plan)
    if (made.outcome === 'noted') ctx.session.ownWork.add(call.callId)
  }).catch(() => undefined)
}

// Work Copilot stopped sends no notification: it leaves the step at once. A step in the
// background left with none takes the turn that stopped it, whose end ends the step.
async function dropStoppedWork($: Kit, ctx: Context, taskId: string | undefined) {
  if (taskId === undefined) {
    return
  }
  const me = $.session.id()
  await changePlan($, plan => {
    writeInto(plan, decide(plan, { is: 'workStopped', sessionId: me, turnId: ctx.session.turnId, taskId }).plan)
  }).catch(() => undefined)
  await refreshBand($)
}

// What a notification of finished work names, if it is one. A shell carries "(shellId: N)", an
// agent its name in quotes; both are told apart by the word that leads the line.
export function readNotice(prompt: string): WorkNotice | undefined {
  if (!prompt.startsWith('<system_notification>')) {
    return undefined
  }
  const shell = SHELL_ID.exec(prompt)?.[1]
  if (shell !== undefined) {
    return { kind: 'shell', id: shell }
  }
  const agent = /Agent "([^"]+)"/.exec(prompt)?.[1]

  return agent === undefined ? undefined : { kind: 'agent', name: agent }
}

// The work a notification names is done, whatever its status, and leaves the step it was part
// of. Answers what to add to the prompt it came in, when it ends work of the running step and
// starts a turn of its own: the step, and what is still going, or that this ends it. With
// `agentId`, the id a later event gave for an agent whose name no earlier call recorded.
export async function noteBackgroundEnd($: Kit, ctx: Context, notice: WorkNotice, prompt: string, agentId?: string): Promise<string | undefined> {
  const taskId = notice.kind === 'shell' ? notice.id : (agentId ?? ctx.session.agentIds.get(notice.name))
  if (taskId === undefined) {
    return undefined
  }
  const me = $.session.id()
  const turnId = ctx.session.isRunning ? ctx.session.turnId : undefined
  const gone = await changePlan($, plan => {
    const made = decide(plan, { is: 'workEnded', sessionId: me, ...(turnId === undefined ? {} : { turnId }), taskId })
    if (made.outcome === 'nothing') return undefined
    writeInto(plan, made.plan)

    return { active: structuredClone(made.plan.active!), steps: structuredClone(made.plan.steps), isTold: made.outcome === 'told' }
  })
  if (gone === undefined) {
    return undefined
  }
  await refreshBand($)
  const { active, steps, isTold } = gone
  if (!isTold) {
    return undefined
  }
  if (turnId === undefined) ctx.session.notice = prompt
  const isLast = isSummingUp(steps, stepMode(steps, active.step, active.isChain, active.then))

  return backgroundContext(steps, active.step, awayWork(active), isLast)
}
