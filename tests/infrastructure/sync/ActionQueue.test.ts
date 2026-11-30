import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import type { ActionQueue, QueuedAction } from '@/domain/ports/ActionQueue'
import { IdbActionQueue, InMemoryActionQueue } from '@/infrastructure/sync/IdbActionQueue'

const vote = (value: 'up' | 'down'): QueuedAction => ({
  kind: 'castVote',
  proposalId: 'p1',
  round: 1,
  value,
})

describe.each([
  ['IndexedDB', () => new IdbActionQueue()],
  ['memory', () => new InMemoryActionQueue()],
])('the %s action queue', (_, make: () => ActionQueue) => {
  let queue: ActionQueue

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
    queue = make()
  })

  it('hands back what was queued, oldest first, each under its own id', async () => {
    await queue.enqueue(vote('up'))
    await queue.enqueue(vote('down'))

    const pending = await queue.pending()

    expect(pending.map((e) => e.action)).toEqual([vote('up'), vote('down')])
    expect(new Set(pending.map((e) => e.id)).size).toBe(2)
    expect(pending[0]!.queuedAt <= pending[1]!.queuedAt).toBe(true)
  })

  it('removes only the entry it is told to', async () => {
    await queue.enqueue(vote('up'))
    await queue.enqueue(vote('down'))
    const [first] = await queue.pending()

    await queue.remove(first!.id)

    expect((await queue.pending()).map((e) => e.action)).toEqual([vote('down')])
  })

  it('sets a refused entry aside with its reason, and can forget it', async () => {
    await queue.enqueue(vote('up'))
    await queue.enqueue(vote('down'))
    const [first, second] = await queue.pending()

    await queue.fail(first!.id, 'closed')
    await queue.fail('not-queued', 'closed')

    expect(await queue.pending()).toEqual([second])
    expect(await queue.failed()).toEqual([{ ...first, reason: 'closed' }])

    await queue.fail(second!.id, 'stale')
    await queue.forgetFailed(first!.id)
    expect((await queue.failed()).map((e) => e.reason)).toEqual(['stale'])
  })
})

describe('what the device keeps between visits', () => {
  // These names are on people's phones: renaming one orphans the queued votes and cached boards there.
  it('keeps queued writes in agora-queue, in a pending and a failed store, across instances', async () => {
    globalThis.indexedDB = new IDBFactory()
    await new IdbActionQueue().enqueue(vote('up'))

    expect(await new IdbActionQueue().pending()).toHaveLength(1)
    const db = await openDB('agora-queue')
    expect([...db.objectStoreNames]).toEqual(['failed', 'pending'])
    db.close()
  })
})
