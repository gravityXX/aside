// What the extension uses of Copilot CLI and of the machine, bound once in copilot.ts. Every
// file below takes this instead of the SDK's own session, so the SDK stays in one file and a test
// can hand the features a plain fake. The members keep the names and shapes the features were
// first written against.

import type { Band } from '../types'
import type { SettingsFile } from './context'

export type Ran = { exitCode: number; stdout: string; stderr: string }

export type DirEntry = { name: string; kind: 'file' | 'dir' | 'other'; size: number }

// One question put to the session's model outside the conversation: `system` and `prompt`
// travel together in one message, since the call has no system slot of its own.
export type ModelRequest = { system: string; prompt: string; timeoutMs?: number }

export type Completion = { isAnswered: true; text: string } | { isAnswered: false; reason: 'aborted' | 'empty-reply' | 'failed'; status?: string }

// What a dialog for editing text gave back: the text when it was accepted, nothing when it was
// cancelled or the terminal cannot show one.
export type Edited = { isFilled: true; text: string } | { isFilled: false }

export type Kit = {
  // The two values the band and the tag scan read, held in memory for this process.
  atoms: {
    band: () => Promise<Band>
    setBand: (next: Band) => Promise<Band>
    files: () => Promise<string[]>
    setFiles: (change: (list: string[]) => string[]) => Promise<string[]>
  }
  clock: { now: () => number; after: (ms: number, run: () => unknown) => void }
  fs: {
    exists: (path: string) => Promise<boolean>
    list: (path: string) => Promise<DirEntry[]>
    read: (path: string) => Promise<string>
    write: (path: string, text: string) => Promise<void>
  }
  model: { complete: (request: ModelRequest) => Promise<Completion> }
  process: { run: (argv: string[], init?: { timeoutMs?: number; stdin?: string; env?: Record<string, string> }) => Promise<Ran> }
  prompt: {
    // Whether the terminal can show the edit dialog at all.
    canEdit: () => boolean
    // The text in a dialog to rework, ready to send.
    edit: (input: { text: string; title: string }) => Promise<Edited>
    // A message to Copilot, sent once the turn running now (if any) has ended.
    submit: (text: string) => Promise<{ drop?: string }>
  }
  session: { id: () => string; root: () => string }
  // The words of /aside config, kept in a file of their own beside the store.
  settings: { read: () => Promise<SettingsFile>; write: (file: SettingsFile) => Promise<void> }
  store: {
    get: (key: string) => Promise<unknown>
    set: (key: string, value: unknown) => Promise<void>
    delete: (key: string) => Promise<void>
    keys: () => Promise<string[]>
  }
  // `log` goes into the transcript and stays; `toast` is a passing line.
  ui: { log: (text: string) => void; toast: (text: string) => void }
}
