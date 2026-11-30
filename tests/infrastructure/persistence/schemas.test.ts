import { describe, it, expect } from 'vitest'
import {
  commentsSchema,
  deleteResultSchema,
  historySchema,
  identitySchema,
  parseBoard,
  previewSchema,
} from '@/infrastructure/persistence/schemas'

const board = {
  version: '2026-09-01T10:00:00.000Z',
  group: { id: 'g', slug: 'abcd1234', name: 'Cuadrilla', ballotOpen: true },
  me: { id: 'p1', name: 'alice' },
  participants: [{ id: 'p1', name: 'alice' }],
  proposals: [
    {
      id: 'pr1',
      groupId: 'g',
      createdBy: 'p1',
      title: 'Trip to the coast',
      description: '',
      tags: [],
      status: 'open',
      round: 1,
      deadline: null,
      closedReason: null,
      estimatedCents: null,
      actualCents: null,
      createdAt: '2026-09-01T10:00:00.000Z',
      updatedAt: '2026-09-01T10:00:00.000Z',
      completedAt: null,
      tally: { up: 0, down: 0, abstain: 0, cast: 0, net: 0 },
      myVote: null,
      votesRevealed: false,
      votes: null,
      pending: ['p1'],
      images: [],
      shares: [],
      payments: [],
      links: [],
    },
  ],
  threads: [],
  history: [],
}

describe('parseBoard', () => {
  it('accepts the payload the rpc returns', () => {
    expect(parseBoard(board).proposals[0]!.title).toBe('Trip to the coast')
  })

  it('rejects a status in Spanish, because the wire protocol is English', () => {
    const spanish = { ...board, proposals: [{ ...board.proposals[0], status: 'aprobada' }] }
    expect(() => parseBoard(spanish)).toThrow()
  })

  it('rejects a payload that carries vote values with no reveal flag set', () => {
    const broken = { ...board, proposals: [{ ...board.proposals[0], votes: 'nope' }] }
    expect(() => parseBoard(broken)).toThrow()
  })

  // The three constraints the zod/mini translation had to carry over by hand, and the three ways
  // that translation could have quietly loosened the contract.
  it('rejects a round that is not positive', () => {
    const zero = { ...board, proposals: [{ ...board.proposals[0], round: 0 }] }
    expect(() => parseBoard(zero)).toThrow()
  })

  it('rejects a cent amount that is not a whole number', () => {
    const fraction = { ...board, proposals: [{ ...board.proposals[0], estimatedCents: 10.5 }] }
    expect(() => parseBoard(fraction)).toThrow()
  })

  it('carries the agora ballot mode, which the board reads to decide what it promises', () => {
    expect(parseBoard(board).group.ballotOpen).toBe(true)
    const secret = { ...board, group: { ...board.group, ballotOpen: false } }
    expect(parseBoard(secret).group.ballotOpen).toBe(false)
  })

  // A secret agora's resolved proposal ships senses with no voter attached. Required here, the
  // whole board would fail to parse and the app would show nothing at all.
  it('accepts a resolved vote with no participant, the shape a secret agora sends', () => {
    const resolved = {
      ...board,
      group: { ...board.group, ballotOpen: false },
      proposals: [
        {
          ...board.proposals[0],
          status: 'approved',
          votesRevealed: true,
          votes: [{ value: 'up' }, { value: 'abstain' }],
          pending: [],
        },
      ],
    }
    const votes = parseBoard(resolved).proposals[0]!.votes!
    expect(votes.map((vote) => vote.value)).toEqual(['up', 'abstain'])
    expect(votes.every((vote) => vote.participantId === undefined)).toBe(true)
  })

  it('still carries the voter when the agora is open', () => {
    const resolved = {
      ...board,
      proposals: [
        {
          ...board.proposals[0],
          status: 'approved',
          votesRevealed: true,
          votes: [{ participantId: 'p1', value: 'up' }],
          pending: [],
        },
      ],
    }
    expect(parseBoard(resolved).proposals[0]!.votes![0]!.participantId).toBe('p1')
  })

  it('takes null where the contract allows it, and nothing else', () => {
    expect(parseBoard(board).proposals[0]!.deadline).toBeNull()
    const wrong = { ...board, proposals: [{ ...board.proposals[0], deadline: 5 }] }
    expect(() => parseBoard(wrong)).toThrow()
  })

  it('carries every field of a full board through untouched, every status, vote and link kind', () => {
    const base = board.proposals[0]!
    const full = {
      ...board,
      proposals: (['open', 'approved', 'rejected', 'debating', 'completed', 'closed'] as const).map(
        (status, i) => ({
          ...base,
          id: `pr${i}`,
          status,
          tally: { up: 2, down: 1, abstain: 1, cast: 4, net: 1 },
          votesRevealed: true,
          votes: [
            { participantId: 'p1', value: 'up' },
            { participantId: 'p2', value: 'down' },
            { value: 'abstain' },
          ],
          images: [{ id: 'i', path: 'a', thumbPath: 'b', width: 1, height: 2, position: 0 }],
          shares: [{ participantId: 'p1', optedIn: true }],
          payments: [{ id: 'pay', participantId: 'p1', cents: 500, createdAt: 'c' }],
          links: [
            { toId: 'pr0', kind: 'related' },
            { toId: 'pr1', kind: 'supersedes' },
          ],
        }),
      ),
      threads: [
        {
          id: 't',
          proposalId: 'pr0',
          authorId: 'p1',
          resolvedAt: null,
          resolvedBy: null,
          createdAt: 'c',
          commentCount: 1,
          comments: [{ id: 'c', authorId: 'p1', body: 'hola', createdAt: 'c' }],
        },
      ],
      history: [
        {
          id: 'h',
          proposalId: null,
          participantId: null,
          type: 't',
          description: 'd',
          createdAt: 'c',
        },
      ],
    }

    expect(parseBoard(full)).toEqual(full)
  })

  it('reads the small replies whole, and only the shapes the server promises', () => {
    const participant = { id: 'p1', name: 'alice' }
    const comment = { id: 'c', authorId: 'p1', body: 'b', createdAt: 'x' }
    const entry = {
      id: 'h',
      proposalId: 'p',
      participantId: 'q',
      type: 't',
      description: 'd',
      createdAt: 'x',
    }
    const preview = { slug: 's', name: 'n', participants: [participant] }

    expect(identitySchema.parse({ ok: true, slug: 's', participant_id: 'p' })).toEqual({
      ok: true,
      slug: 's',
      participant_id: 'p',
    })
    expect(() => identitySchema.parse({ ok: false, slug: 's', participant_id: 'p' })).toThrow()
    expect(commentsSchema.parse([comment])).toEqual([comment])
    expect(historySchema.parse([entry])).toEqual([entry])
    expect(previewSchema.parse(preview)).toEqual(preview)
    expect(deleteResultSchema.parse({ ok: true, storage_paths: ['a'] })).toEqual({
      ok: true,
      storage_paths: ['a'],
    })
    expect(deleteResultSchema.parse({ ok: false, error: 'name_mismatch' })).toEqual({
      ok: false,
      error: 'name_mismatch',
    })
    expect(() => deleteResultSchema.parse({ ok: true, error: 'name_mismatch' })).toThrow()
    expect(() => deleteResultSchema.parse({ ok: false, error: 'other' })).toThrow()
  })
})
