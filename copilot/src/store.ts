// The store behind `Kit.store`: one JSON file per key under ~/.copilot/aside/store, shared by
// every Copilot session on the machine. A key's file is named by the
// key's hash, so any key is a valid file name, and holds the key beside the value, which is how
// `keys` lists them. Each write goes to a temporary file and is renamed over the key's file, so a
// reader never sees half of one and two sessions never write over each other's other keys.

import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Where aside keeps what it holds: ASIDE_HOME if set, else `aside` under COPILOT_HOME as Copilot
// reads it, else under ~/.copilot.
export const asideHome = (env: NodeJS.ProcessEnv = process.env) => env.ASIDE_HOME ?? join(env.COPILOT_HOME ?? join(homedir(), '.copilot'), 'aside')

type Saved = { key: string; value: unknown }

export type Store = {
  get: (key: string) => Promise<unknown>
  set: (key: string, value: unknown) => Promise<void>
  delete: (key: string) => Promise<void>
  keys: () => Promise<string[]>
}

const fileOf = (dir: string, key: string) => join(dir, `${createHash('sha256').update(key).digest('hex').slice(0, 40)}.json`)

// None only when there is no such file. One that cannot be read throws: taken for an empty
// queue, it would be written over with the next entry alone.
const readRecord = async (path: string): Promise<Saved | undefined> => {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined
    }
    throw error
  }
  const parsed = JSON.parse(text) as Partial<Saved>

  return typeof parsed.key === 'string' ? { key: parsed.key, value: parsed.value } : undefined
}

export function fileStore(home: string): Store {
  const dir = join(home, 'store')
  let counter = 0

  return {
    async get(key) {
      const record = await readRecord(fileOf(dir, key))

      return record?.key === key ? record.value : undefined
    },
    async set(key, value) {
      await mkdir(dir, { recursive: true })
      const path = fileOf(dir, key)
      const temporary = `${path}.${process.pid}.${(counter += 1)}.tmp`
      await writeFile(temporary, JSON.stringify({ key, value }), 'utf8')
      await rename(temporary, path)
    },
    async delete(key) {
      await rm(fileOf(dir, key), { force: true })
    },
    async keys() {
      let names: string[]
      try {
        names = await readdir(dir)
      } catch {
        return []
      }
      const records = await Promise.all(names.filter(name => name.endsWith('.json')).map(name => readRecord(join(dir, name)).catch(() => undefined)))

      return records.flatMap(record => (record ? [record.key] : []))
    },
  }
}
