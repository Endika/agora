import { describe, it, expect, afterEach, vi } from 'vitest'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import type { BoardSnapshot } from '@/domain/repositories/BoardRepository'
import { InMemoryBoardStore, type BoardStore } from '@/infrastructure/persistence/BoardStore'
import { IdbBoardStore } from '@/infrastructure/persistence/IdbBoardStore'

const board: BoardSnapshot = {
  version: 'v1',
  group: { id: 'g', slug: 's', name: 'Casa', ballotOpen: true },
  me: { id: 'p1', name: 'Ane' },
  participants: [],
  proposals: [],
  threads: [],
  history: [],
}

describe.each([
  ['IndexedDB', () => ((globalThis.indexedDB = new IDBFactory()), new IdbBoardStore())],
  ['memory', () => new InMemoryBoardStore()],
])('the %s board store', (_, make: () => BoardStore) => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('lists boards least recently used first, a save counting as a use', async () => {
    const store = make()
    vi.useFakeTimers({ toFake: ['Date'] })
    for (const slug of ['a', 'b', 'a']) {
      vi.setSystemTime(Date.now() + 1000)
      await store.save(slug, board)
    }

    expect(await store.slugs()).toEqual(['b', 'a'])
    expect(await store.load('missing')).toBeNull()
  })
})
