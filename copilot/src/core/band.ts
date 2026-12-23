// The line the status bar shows: what waits and where the plan is. The extension writes it to a
// file per session (copilot.ts), and extensions/aside/statusline.mjs prints it. Pure, so a test reads it.

import type { Band } from '../../types'
import { formatCount, formatProgress } from './text'

// Empty when nothing of this project waits and no plan is in play. The queues every project sees
// draw no line by themselves: it would stand in each project, over ideas that are not its own.
export function bandLine(now: Band): string {
  const waiting = now.ideas + now.comments + now.tags
  const left = now.steps - now.done
  if (waiting === 0 && left === 0 && now.running === undefined && !now.named?.some(one => one.isLocal)) {
    return ''
  }
  const parts: string[] = []
  const plan = `plan ${formatProgress(now.done, now.steps)}`
  if (now.running !== undefined) parts.push(`${plan} · step ${now.running} running${now.isBackground ? ' in the background' : ''}`)
  else if (now.waiting !== undefined) parts.push(`${plan} · step ${now.waiting} waits for you`)
  else if (now.paused !== undefined) parts.push(`${plan} · paused after step ${now.paused}`)
  else if (left > 0) parts.push(plan)
  if (now.ideas) parts.push(formatCount(now.ideas, 'idea'))
  if (now.comments + now.tags) parts.push(formatCount(now.comments + now.tags, 'comment'))
  const queues = (now.global ? 1 : 0) + (now.named?.length ?? 0)
  const elsewhere = (now.global ?? 0) + (now.named ?? []).reduce((sum, one) => sum + one.count, 0)
  if (elsewhere) parts.push(`${elsewhere} in ${queues === 1 ? 'another queue' : 'other queues'}`)

  return `aside: ${parts.join(', ')}`
}
