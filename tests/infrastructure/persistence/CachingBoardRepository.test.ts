import { describe, it, expect } from 'vitest'
import { CachingBoardRepository } from '@/infrastructure/persistence/CachingBoardRepository'
import { InMemoryBoardStore } from '@/infrastructure/persistence/BoardStore'
import { InMemoryBoardRepository } from '@/infrastructure/persistence/InMemoryBoardRepository'
import type { BoardSnapshot } from '@/domain/repositories/BoardRepository'
import { recordingRepository } from '../support/recordingRepository'
import { makeProposal } from '../../domain/support/makeProposal'

type Thread = BoardSnapshot['threads'][number]
type Entry = BoardSnapshot['history'][number]

const thread = (id: string, commentCount = 0): Thread => ({
  id,
  proposalId: 'p1',
  authorId: 'a',
  resolvedAt: null,
  resolvedBy: null,
  createdAt: '2026-09-01T10:00:00.000Z',
  commentCount,
  comments: [],
})

const entry = (id: string): Entry => ({
  id,
  proposalId: null,
  participantId: null,
  type: 't',
  description: id,
  createdAt: '2026-09-01T10:00:00.000Z',
})

const snapshot = (version: string, over: Partial<BoardSnapshot> = {}): BoardSnapshot => ({
  version,
  group: { id: 'g', slug: 's', name: 'Casa', ballotOpen: true },
  me: { id: 'a', name: 'Ane' },
  participants: [],
  proposals: [],
  threads: [],
  history: [],
  ...over,
})

/** A server that answers with the boards it is handed, and writes down what it was asked. */
function scripted(full: BoardSnapshot, delta?: BoardSnapshot) {
  const { repo: remote, calls } = recordingRepository((method, input) => {
    if (method === 'getBoard') return full
    if (method === 'getVersion') return delta?.version ?? full.version
    if (method === 'getBoardSince') return delta ?? full
    if (method === 'deleteAgora')
      return { ok: (input as { confirmName: string }).confirmName === 'Casa' }
    return undefined
  })
  const store = new InMemoryBoardStore()
  return { calls, store, repo: new CachingBoardRepository(remote, store) }
}

async function seed() {
  const remote = new InMemoryBoardRepository()
  const { slug } = await remote.createAgora({
    name: 'Cuadrilla',
    creatorName: 'alice',
    ballotOpen: true,
  })
  await remote.addParticipant({ slug, name: 'bob' })
  remote.actAs(remote.participantId(slug, 'alice'))
  const proposalId = await remote.createProposal({ slug, title: 'Trip to the coast' })
  const store = new InMemoryBoardStore()
  const repo = new CachingBoardRepository(remote, store)
  const reads = () => remote.calls.filter((c) => c.startsWith('get'))
  return { remote, store, repo, slug, proposalId, reads }
}

describe('CachingBoardRepository', () => {
  it('asks for the whole board once and then only for its version', async () => {
    const { repo, slug, reads } = await seed()
    await repo.getBoard(slug)
    await repo.getBoard(slug)
    await repo.getBoard(slug)

    expect(reads().filter((c) => c === 'getBoard')).toHaveLength(1)
    expect(reads().filter((c) => c === 'getVersion')).toHaveLength(2)
    expect(reads()).not.toContain('getBoardSince')
  })

  it('fetches only the delta when the version moved', async () => {
    const { remote, repo, slug, proposalId, reads } = await seed()
    await repo.getBoard(slug)

    remote.actAs(remote.participantId(slug, 'bob'))
    await remote.castVote({ proposalId, round: 1, value: 'up' })

    const board = await repo.getBoard(slug)
    expect(reads().filter((c) => c === 'getBoard')).toHaveLength(1)
    expect(reads()).toContain('getBoardSince')
    expect(board.proposals[0]!.tally.cast).toBe(1)
  })

  it('shows my own write without refetching the board', async () => {
    const { repo, slug, proposalId, reads } = await seed()
    await repo.getBoard(slug)
    const before = reads().length

    await repo.castVote({ proposalId, round: 1, value: 'up' })
    const board = await repo.getBoard(slug)

    expect(board.proposals[0]!.myVote).toBe('up')
    expect(reads().filter((c) => c === 'getBoard')).toHaveLength(1)
    // One delta for the write, then a version check that finds nothing new.
    expect(reads().length - before).toBe(2)
  })

  it('serves the cached board when the version has not moved', async () => {
    const { repo, slug } = await seed()
    const first = await repo.getBoard(slug)
    const second = await repo.getBoard(slug)
    expect(second).toEqual(first)
  })

  it('keeps three agoras on the device and forgets the oldest', async () => {
    const { remote, store, repo, slug: first } = await seed()
    await repo.getBoard(first)
    for (const name of ['second', 'third', 'fourth']) {
      const { slug } = await remote.createAgora({ name, creatorName: 'alice', ballotOpen: true })
      await repo.getBoard(slug)
    }
    const kept = await store.slugs()
    expect(kept).toHaveLength(3)
    expect(kept).not.toContain(first)
  })

  /**
   * The two failures the catch has to tell apart. A dead network must not reach the UI — opening the
   * board on a train is the whole reason the snapshot is on the device. Being removed from the agora
   * must, and it must take the copy with it: before this, a device whose name the group had deleted
   * went on serving its own snapshot for ever, offline, with no way back to the join screen.
   */
  it('sigue sirviendo la copia cuando la red se cae', async () => {
    const { remote, repo, slug, store } = await seed()
    const first = await repo.getBoard(slug)

    remote.getVersion = () => Promise.reject(new Error('Failed to fetch'))

    const again = await repo.getBoard(slug)
    expect(again.group.slug).toBe(first.group.slug)
    expect(await store.load(slug)).not.toBeNull()
  })

  it('deja de servirla, y la olvida, cuando el servidor dice que ya no estás en el ágora', async () => {
    const { remote, repo, slug, store } = await seed()
    await repo.getBoard(slug)
    expect(await store.load(slug)).not.toBeNull()

    remote.getVersion = () =>
      Promise.reject(Object.assign(new Error('unknown participant'), { code: 'PT403' }))

    await expect(repo.getBoard(slug)).rejects.toMatchObject({ code: 'PT403' })
    expect(await store.load(slug)).toBeNull()
  })

  it('merges a delta: fresh rows replace their old copy, new ones join, history keeps its last 50', async () => {
    const cached = snapshot('v1', {
      participants: [{ id: 'a', name: 'Ane' }],
      proposals: [makeProposal({ id: 'p0' }), makeProposal({ id: 'p1', title: 'old' })],
      threads: [thread('t0'), thread('t1')],
      history: Array.from({ length: 50 }, (_, i) => entry(`h${i}`)),
    })
    const delta = snapshot('v2', {
      proposals: [makeProposal({ id: 'p1', title: 'new' }), makeProposal({ id: 'p2' })],
      threads: [thread('t1', 3), thread('t2')],
      history: [entry('h49'), entry('h50')],
    })
    const { repo } = scripted(cached, delta)
    await repo.getBoard('s')

    const merged = await repo.getBoard('s')

    expect(merged.version).toBe('v2')
    expect(merged.proposals.map((p) => [p.id, p.title])).toEqual([
      ['p0', 'A proposal'],
      ['p1', 'new'],
      ['p2', 'A proposal'],
    ])
    expect(merged.threads.map((t) => [t.id, t.commentCount])).toEqual([
      ['t0', 0],
      ['t1', 3],
      ['t2', 0],
    ])
    expect(merged.history.map((h) => h.id)).toEqual([
      ...Array.from({ length: 49 }, (_, i) => `h${i + 1}`),
      'h50',
    ])
    expect(merged.participants).toEqual([{ id: 'a', name: 'Ane' }])
  })

  it('takes the roster from a delta that carries one', async () => {
    const roster = [{ id: 'b', name: 'Bea' }]
    const { repo } = scripted(
      snapshot('v1', { participants: [{ id: 'a', name: 'Ane' }] }),
      snapshot('v2', { participants: roster }),
    )
    await repo.getBoard('s')

    expect((await repo.getBoard('s')).participants).toEqual(roster)
  })

  const PROPOSAL_WRITES: [string, (r: CachingBoardRepository) => Promise<unknown>][] = [
    ['updateProposal', (r) => r.updateProposal({ proposalId: 'p1', title: 't' })],
    ['castVote', (r) => r.castVote({ proposalId: 'p1', round: 1, value: 'up' })],
    ['reopenProposal', (r) => r.reopenProposal('p1')],
    ['closeProposal', (r) => r.closeProposal({ proposalId: 'p1', reason: 'r' })],
    ['completeProposal', (r) => r.completeProposal({ proposalId: 'p1', actualCents: 5 })],
    [
      'addThread',
      (r) => r.addThread({ threadId: 't', proposalId: 'p1', commentId: 'c', body: 'b' }),
    ],
    ['setExpenseShare', (r) => r.setExpenseShare({ proposalId: 'p1', optedIn: true })],
    ['addPayment', (r) => r.addPayment({ id: 'x', proposalId: 'p1', cents: 5 })],
    [
      'attachImage',
      (r) =>
        r.attachImage({
          id: 'i',
          proposalId: 'p1',
          path: 'a',
          thumbPath: 'b',
          width: 1,
          height: 1,
          bytes: 1,
        }),
    ],
    ['createProposal', (r) => r.createProposal({ slug: 's', title: 't' })],
  ]

  it.each(PROPOSAL_WRITES)(
    'refreshes the cached board from its delta after %s',
    async (name, write) => {
      const { repo, calls } = scripted(
        snapshot('v1', { proposals: [makeProposal({ id: 'p1' }), makeProposal({ id: 'p2' })] }),
      )
      await repo.getBoard('s')
      calls.length = 0

      await write(repo)

      expect(calls.map((c) => c.method)).toEqual([name, 'getBoardSince'])
    },
  )

  it('refreshes nothing for a proposal no cached board holds, nor without a cached board', async () => {
    const { repo, calls } = scripted(snapshot('v1', { proposals: [makeProposal({ id: 'p1' })] }))
    await repo.getBoard('s')
    calls.length = 0

    await repo.castVote({ proposalId: 'elsewhere', round: 1, value: 'up' })
    await repo.createProposal({ slug: 'never-opened', title: 't' })

    expect(calls.map((c) => c.method)).toEqual(['castVote', 'createProposal'])
  })

  it('skips a board forgotten while it searched for the proposal', async () => {
    const { repo, calls, store } = scripted(
      snapshot('v1', { proposals: [makeProposal({ id: 'p1' })] }),
    )
    await repo.getBoard('s')
    calls.length = 0
    store.load = async () => null

    await repo.castVote({ proposalId: 'p1', round: 1, value: 'up' })

    expect(calls.map((c) => c.method)).toEqual(['castVote'])
  })

  it.each([
    [
      'createAgora',
      (r: CachingBoardRepository) =>
        r.createAgora({ name: 'n', creatorName: 'c', ballotOpen: true }),
    ],
    ['preview', (r: CachingBoardRepository) => r.preview('s')],
    ['getVersion', (r: CachingBoardRepository) => r.getVersion('s')],
    ['getBoardSince', (r: CachingBoardRepository) => r.getBoardSince('s', 'v0')],
    [
      'addComment',
      (r: CachingBoardRepository) => r.addComment({ commentId: 'c', threadId: 't', body: 'b' }),
    ],
    [
      'threadComments',
      (r: CachingBoardRepository) => r.threadComments({ slug: 's', threadId: 't' }),
    ],
    [
      'setThreadResolved',
      (r: CachingBoardRepository) => r.setThreadResolved({ threadId: 't', resolved: true }),
    ],
    ['removePayment', (r: CachingBoardRepository) => r.removePayment('x')],
    ['history', (r: CachingBoardRepository) => r.history({ slug: 's' })],
  ])('passes %s straight through, cache untouched', async (name, call) => {
    const { repo, calls, store } = scripted(
      snapshot('v1', { proposals: [makeProposal({ id: 'p1' })] }),
    )
    await repo.getBoard('s')
    calls.length = 0

    await call(repo)

    expect(calls.map((c) => c.method)).toEqual([name])
    expect(await store.load('s')).not.toBeNull()
  })

  it('forgets the cached board when the identity changes or the agora goes, not on a wrong name', async () => {
    const { repo, store } = scripted(snapshot('v1'))
    const opened = async () => {
      await repo.getBoard('s')
      return store
    }

    await opened()
    await repo.deleteAgora({ slug: 's', confirmName: 'wrong' })
    expect(await store.load('s')).not.toBeNull()

    for (const change of [
      () => repo.claim({ slug: 's', participantId: 'p' }),
      () => repo.addParticipant({ slug: 's', name: 'Bea' }),
      () => repo.deleteAgora({ slug: 's', confirmName: 'Casa' }),
    ]) {
      await opened()
      await change()
      expect(await store.load('s')).toBeNull()
    }
  })
})
