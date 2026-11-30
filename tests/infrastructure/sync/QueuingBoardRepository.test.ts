import { describe, it, expect } from 'vitest'
import type { BoardRepository } from '@/domain/repositories/BoardRepository'
import { InMemoryActionQueue } from '@/infrastructure/sync/IdbActionQueue'
import { QueuingBoardRepository } from '@/infrastructure/sync/QueuingBoardRepository'
import { QueueReplayer } from '@/infrastructure/sync/QueueReplayer'
import { FakeOnlineDetector } from '@/infrastructure/network/OnlineDetector'
import { recordingRepository } from '../support/recordingRepository'

const offlineError = new Error('Failed to fetch')
const refusal = Object.assign(new Error('vote closed'), { code: 'PT409' })

type Write = [string, Record<string, unknown>, (r: BoardRepository) => Promise<void>]
const QUEUED: Write[] = [
  [
    'castVote',
    { proposalId: 'p', round: 1, value: 'up' },
    (r) => r.castVote({ proposalId: 'p', round: 1, value: 'up' }),
  ],
  [
    'addThread',
    { threadId: 't', proposalId: 'p', commentId: 'c', body: 'b' },
    (r) => r.addThread({ threadId: 't', proposalId: 'p', commentId: 'c', body: 'b' }),
  ],
  [
    'addComment',
    { commentId: 'c', threadId: 't', body: 'b' },
    (r) => r.addComment({ commentId: 'c', threadId: 't', body: 'b' }),
  ],
  [
    'setThreadResolved',
    { threadId: 't', resolved: true },
    (r) => r.setThreadResolved({ threadId: 't', resolved: true }),
  ],
  [
    'setExpenseShare',
    { proposalId: 'p', optedIn: true },
    (r) => r.setExpenseShare({ proposalId: 'p', optedIn: true }),
  ],
]

function setup(fail?: unknown) {
  const { repo: inner, calls } = recordingRepository(() => {
    if (fail) throw fail
  })
  const queue = new InMemoryActionQueue()
  const network = new FakeOnlineDetector()
  return { inner, calls, queue, network, repo: new QueuingBoardRepository(inner, queue, network) }
}

const queued = async (queue: InMemoryActionQueue) => (await queue.pending()).map((e) => e.action)

describe('QueuingBoardRepository', () => {
  it.each(QUEUED)('sends %s straight away when online', async (method, input, write) => {
    const { repo, calls, queue } = setup()

    await write(repo)

    expect(calls).toEqual([{ method, input }])
    expect(await queued(queue)).toEqual([])
  })

  it.each(QUEUED)('queues %s without trying while offline', async (kind, input, write) => {
    const { repo, calls, queue, network } = setup()
    network.goOffline()

    await write(repo)

    expect(calls).toEqual([])
    expect(await queued(queue)).toEqual([{ kind, ...input }])
  })

  it('queues a write whose request failed, but lets a refusal through unqueued', async () => {
    const dead = setup(offlineError)
    await dead.repo.castVote({ proposalId: 'p', round: 1, value: 'up' })
    expect(await queued(dead.queue)).toHaveLength(1)

    const refused = setup(refusal)
    await expect(refused.repo.castVote({ proposalId: 'p', round: 1, value: 'up' })).rejects.toBe(
      refusal,
    )
    expect(await queued(refused.queue)).toEqual([])
  })

  it.each([
    [
      'createAgora',
      (r: BoardRepository) => r.createAgora({ name: 'n', creatorName: 'c', ballotOpen: true }),
    ],
    ['preview', (r: BoardRepository) => r.preview('s')],
    ['claim', (r: BoardRepository) => r.claim({ slug: 's', participantId: 'p' })],
    ['addParticipant', (r: BoardRepository) => r.addParticipant({ slug: 's', name: 'n' })],
    ['deleteAgora', (r: BoardRepository) => r.deleteAgora({ slug: 's', confirmName: 'n' })],
    ['getVersion', (r: BoardRepository) => r.getVersion('s')],
    ['getBoard', (r: BoardRepository) => r.getBoard('s')],
    ['getBoardSince', (r: BoardRepository) => r.getBoardSince('s', 'v')],
    ['createProposal', (r: BoardRepository) => r.createProposal({ slug: 's', title: 't' })],
    ['updateProposal', (r: BoardRepository) => r.updateProposal({ proposalId: 'p', title: 't' })],
    ['reopenProposal', (r: BoardRepository) => r.reopenProposal('p')],
    ['closeProposal', (r: BoardRepository) => r.closeProposal({ proposalId: 'p', reason: 'r' })],
    [
      'completeProposal',
      (r: BoardRepository) => r.completeProposal({ proposalId: 'p', actualCents: 1 }),
    ],
    ['threadComments', (r: BoardRepository) => r.threadComments({ slug: 's', threadId: 't' })],
    ['addPayment', (r: BoardRepository) => r.addPayment({ id: 'x', proposalId: 'p', cents: 1 })],
    ['removePayment', (r: BoardRepository) => r.removePayment('x')],
    ['history', (r: BoardRepository) => r.history({ slug: 's' })],
    [
      'attachImage',
      (r: BoardRepository) =>
        r.attachImage({
          id: 'i',
          proposalId: 'p',
          path: 'a',
          thumbPath: 'b',
          width: 1,
          height: 1,
          bytes: 1,
        }),
    ],
  ])('passes %s straight through, never queued even offline', async (method, call) => {
    const { repo, calls, queue, network } = setup()
    network.goOffline()

    await call(repo)

    expect(calls.map((c) => c.method)).toEqual([method])
    expect(await queued(queue)).toEqual([])
  })
})

describe('QueueReplayer', () => {
  it('replays every kind of queued write to its own call, and counts them', async () => {
    const { repo, queue, network } = setup()
    network.goOffline()
    for (const [, , write] of QUEUED) await write(repo)
    const server = recordingRepository()

    const result = await new QueueReplayer(server.repo, queue).run()

    expect(server.calls).toEqual(
      QUEUED.map(([method, input]) => ({ method, input: { kind: method, ...input } })),
    )
    expect(result).toEqual({ sent: 5, failed: 0 })
    expect(await queued(queue)).toEqual([])
  })

  it('stops at a dead network, keeping the rest, and sets a refusal aside with its reason', async () => {
    const { repo, queue, network } = setup()
    network.goOffline()
    for (const [, , write] of QUEUED.slice(0, 3)) await write(repo)
    let answers = [undefined, refusal, offlineError]
    const server = recordingRepository(() => {
      const answer = answers.shift()
      if (answer) throw answer
    })

    expect(await new QueueReplayer(server.repo, queue).run()).toEqual({ sent: 1, failed: 1 })
    expect((await queue.failed()).map((e) => e.reason)).toEqual(['vote closed'])
    expect((await queued(queue)).map((a) => a.kind)).toEqual(['addComment'])
    answers = []
  })
})
