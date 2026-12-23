// The Kit over a Copilot session: everything the features ask of the machine and the session,
// answered with what Copilot's extension API gives. The one file that touches the session's
// own calls, so a fake session in a test stands in for Copilot here and nowhere else.

import { spawn } from 'node:child_process'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { Session } from '@microsoft/copilot-sdk/extension'

import type { Band } from '../types'
import { bandLine } from './core/band'
import { describeError } from './core/text'
import type { SettingsFile } from './context'
import type { Completion, DirEntry, Kit, Ran } from './kit'
import { fileStore } from './store'

// What the Kit needs of the session. `session` is read at each call, as it exists only once
// the extension has joined; `root` is the working directory the hooks last reported.
export type Host = {
  session: () => Session
  sessionId: () => string
  root: () => string
  home: string
}

export const EMPTY_BAND: Band = { ideas: 0, comments: 0, tags: 0, steps: 0, done: 0 }

// Where the status bar script finds the line of this session.
export const bandPath = (home: string, sessionId: string) => join(home, 'band', `${sessionId}.txt`)

const MAX_OUTPUT = 16 * 1024 * 1024

function runProcess(argv: string[], init: { timeoutMs?: number; stdin?: string; env?: Record<string, string> } = {}): Promise<Ran> {
  return new Promise(resolve => {
    const [command, ...args] = argv
    if (command === undefined) {
      resolve({ exitCode: 127, stdout: '', stderr: 'no command' })
      return
    }
    const child = spawn(command, args, { env: { ...process.env, ...init.env }, stdio: ['pipe', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    let isDone = false
    const finish = (ran: Ran) => {
      if (isDone) return
      isDone = true
      clearTimeout(timer)
      resolve(ran)
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish({ exitCode: 124, stdout, stderr: `${stderr}timed out` })
    }, init.timeoutMs ?? 60_000)
    // Decoded by the stream, which holds back a letter cut in two between chunks.
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (stdout.length < MAX_OUTPUT) stdout += chunk
    })
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      if (stderr.length < MAX_OUTPUT) stderr += chunk
    })
    child.on('error', error => finish({ exitCode: 127, stdout, stderr: describeError(error) }))
    child.on('close', code => finish({ exitCode: code ?? 1, stdout, stderr }))
    child.stdin.on('error', () => undefined)
    child.stdin.end(init.stdin ?? '')
  })
}

async function listDirectory(path: string): Promise<DirEntry[]> {
  const entries = await readdir(path, { withFileTypes: true })

  return Promise.all(
    entries.map(async (entry): Promise<DirEntry> => {
      const kind = entry.isDirectory() ? 'dir' : entry.isFile() ? 'file' : 'other'
      const size = kind === 'file' ? (await stat(join(path, entry.name)).catch(() => undefined))?.size ?? 0 : 0

      return { name: entry.name, kind, size }
    }),
  )
}

// One question to the session's model that never enters the conversation. The call has no
// system slot, so the system text leads the question.
async function ask(session: Session, system: string, prompt: string, timeoutMs: number): Promise<Completion> {
  let timer: NodeJS.Timeout | undefined
  const timedOut = new Promise<'timeout'>(resolve => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs)
  })
  try {
    const query = session.rpc.ui.ephemeralQuery({ question: `${system}\n\n${prompt}` })
    // A query that fails after the timeout has nobody left to hear it.
    query.catch(() => undefined)
    const result = await Promise.race([query, timedOut])
    if (result === 'timeout') {
      return { isAnswered: false, reason: 'aborted' }
    }
    const text = result.answer?.trim() ?? ''

    return text === '' ? { isAnswered: false, reason: 'empty-reply' } : { isAnswered: true, text }
  } catch (error) {
    return { isAnswered: false, reason: 'failed', status: describeError(error) }
  } finally {
    clearTimeout(timer)
  }
}

export function kitOf(host: Host): Kit {
  const store = fileStore(host.home)
  const configPath = join(host.home, 'config.json')
  let band = EMPTY_BAND
  let files: string[] = []
  // Writes of the band file in the order the bands came, so an older line never lands last.
  let written: Promise<unknown> = Promise.resolve()

  const writeBand = (next: Band) => {
    const path = bandPath(host.home, host.sessionId())
    written = written
      .then(async () => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, bandLine(next), 'utf8')
      })
      .catch(() => undefined)
  }

  const say = (text: string, options?: { ephemeral?: boolean }) => {
    host
      .session()
      .log(text, options)
      .catch(() => undefined)
  }

  return {
    atoms: {
      band: async () => band,
      setBand: async next => {
        band = next
        writeBand(next)

        return next
      },
      files: async () => files,
      setFiles: async change => {
        files = change(files)

        return files
      },
    },
    clock: {
      now: () => Date.now(),
      after: (ms, run) => {
        setTimeout(() => {
          Promise.resolve()
            .then(run)
            .catch(() => undefined)
        }, ms)
      },
    },
    fs: {
      exists: path => stat(path).then(() => true, () => false),
      list: listDirectory,
      read: path => readFile(path, 'utf8'),
      write: async (path, text) => {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, text, 'utf8')
      },
    },
    model: { complete: ({ system, prompt, timeoutMs }) => ask(host.session(), system, prompt, timeoutMs ?? 60_000) },
    process: { run: runProcess },
    prompt: {
      canEdit: () => host.session().capabilities.ui?.elicitation === true,
      edit: async ({ text, title }) => {
        try {
          const edited = await host.session().ui.input(title, { title, default: text })

          return edited === null ? { isFilled: false } : { isFilled: true, text: edited }
        } catch {
          return { isFilled: false }
        }
      },
      submit: async text => {
        try {
          await host.session().send({ prompt: text, mode: 'enqueue' })

          return {}
        } catch (error) {
          return { drop: describeError(error) }
        }
      },
    },
    session: { id: () => host.sessionId(), root: () => host.root() },
    settings: {
      read: async () => {
        try {
          const parsed: unknown = JSON.parse(await readFile(configPath, 'utf8'))

          return typeof parsed === 'object' && parsed !== null ? (parsed as SettingsFile) : {}
        } catch {
          return {}
        }
      },
      write: async file => {
        await mkdir(dirname(configPath), { recursive: true })
        await writeFile(configPath, JSON.stringify(file, null, 2), 'utf8')
      },
    },
    store,
    ui: {
      log: text => say(text),
      toast: text => say(text, { ephemeral: true }),
    },
  }
}
