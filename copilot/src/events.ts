// What the extension hears of a session, in the words the features use: the start and the end
// of a turn of the main agent, and a notice that work running in the background has ended. The
// wiring (build.ts) makes them out of Copilot's hooks and events; the features never see those.

export type TurnEnd = {
  // Made by the extension: Copilot gives a turn no id of its own that a tool or a hook can see.
  turnId: string
  // 'answer': the main agent went idle by itself. 'aborted': the person stopped it. 'error':
  // the session failed in it.
  reason: 'answer' | 'aborted' | 'error'
  durationMs: number
  // The last thing the main agent said in the turn, if it said anything.
  answer?: string
}

export type TurnEndReason = TurnEnd['reason']

// A background shell or agent that has finished, as its notification names it. An agent is
// named by its name, a shell by its id, which is what the notification's text holds of each.
export type WorkNotice = { kind: 'shell'; id: string } | { kind: 'agent'; name: string }

// A tool call of the main agent that has ended, as the features read it.
export type ToolCall = {
  tool: string
  args: Record<string, unknown>
  callId: string
  text: string
  isError: boolean
}
