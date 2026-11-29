// The part of @microsoft/copilot-sdk/extension that aside uses. Copilot supplies the real
// module at run time, so nothing is installed; this stub keeps the type check small and names
// exactly what the extension depends on.

declare module '@microsoft/copilot-sdk/extension' {
  export type HookBase = {
    // Set when a sub-agent, not the main agent, caused the hook.
    agentId?: string
    sessionId: string
    workingDirectory: string
  }

  export type ToolResultObject = { textResultForLlm: string; resultType: 'success' | 'failure' | 'rejected' | 'denied' }

  export type SessionEvent = {
    type: string
    id?: string
    timestamp?: string
    agentId?: string
    data: Record<string, any>
  }

  export type ToolHandlerResult = string | ToolResultObject

  export type Tool = {
    name: string
    description?: string
    parameters?: Record<string, unknown>
    handler: (args: any, invocation: { sessionId: string; toolCallId: string; toolName: string }) => ToolHandlerResult | Promise<ToolHandlerResult>
    skipPermission?: boolean
    defer?: 'auto' | 'never'
  }

  export type CommandContext = { sessionId: string; command: string; commandName: string; args: string }

  export type CommandDefinition = {
    name: string
    description?: string
    handler: (context: CommandContext) => void | Promise<void>
  }

  export type UserPromptOutput = { decision?: 'block'; reason?: string; modifiedPrompt?: string; additionalContext?: string }

  export type Hooks = {
    onUserPromptSubmitted?: (input: HookBase & { prompt: string }, invocation: { sessionId: string }) => UserPromptOutput | void | Promise<UserPromptOutput | void>
    onPreToolUse?: (input: HookBase & { toolCallId?: string; toolName: string; toolArgs: unknown }, invocation: { sessionId: string }) => void | Promise<void>
    onPostToolUse?: (
      input: HookBase & { toolCallId?: string; toolName: string; toolArgs: unknown; toolResult: ToolResultObject },
      invocation: { sessionId: string },
    ) => void | Promise<void>
    onPostToolUseFailure?: (
      input: HookBase & { toolCallId?: string; toolName: string; toolArgs: unknown; error: string },
      invocation: { sessionId: string },
    ) => void | Promise<void>
    onSessionEnd?: (input: HookBase & { reason: string }, invocation: { sessionId: string }) => void | Promise<void>
  }

  export type Session = {
    readonly sessionId: string
    readonly workspacePath: string | undefined
    readonly capabilities: { ui?: { elicitation?: boolean } }
    readonly ui: { input: (message: string, options?: { title?: string; description?: string; default?: string }) => Promise<string | null> }
    readonly rpc: { ui: { ephemeralQuery: (params: { question: string }) => Promise<{ answer?: string }> } }
    log: (message: string, options?: { level?: 'info' | 'warning' | 'error'; ephemeral?: boolean }) => Promise<void>
    send: (options: { prompt: string; mode?: 'enqueue' | 'immediate' }) => Promise<string>
    abort: () => Promise<void>
    on: (handler: (event: SessionEvent) => void) => () => void
  }

  export type JoinSessionOptions = {
    tools?: Tool[]
    commands?: CommandDefinition[]
    hooks?: Hooks
  }

  export function joinSession(options: JoinSessionOptions): Promise<Session>
}
