import { describe, it, expect } from 'vitest'
import { settle } from '@/domain/services/Settlement'

describe('settle', () => {
  it('answers the question people actually ask: how much is left of mine', () => {
    // 1000 € between two is 500 each; putting in 100 leaves 400.
    const result = settle({
      totalCents: 100_000,
      optedIn: ['a', 'b'],
      payments: [
        { id: 'p1', participantId: 'a', cents: 10_000, createdAt: '2026-09-01T10:00:00.000Z' },
      ],
    })
    const a = result.balances.find((balance) => balance.participantId === 'a')!
    expect(a).toMatchObject({ shareCents: 50_000, paidCents: 10_000, leftCents: 40_000 })
    expect(result.balances.find((balance) => balance.participantId === 'b')!.leftCents).toBe(50_000)
  })

  it('has nothing to split when nobody is in, or there is no amount, but still counts what was paid', () => {
    const paid = [{ id: 'x', participantId: 'a', cents: 300, createdAt: 'c' }]
    expect(settle({ totalCents: 10_000, optedIn: [], payments: paid })).toEqual({
      totalCents: 10_000,
      paidCents: 300,
      leftCents: 9_700,
      balances: [],
    })
    expect(settle({ totalCents: null, optedIn: ['a'], payments: paid })).toEqual({
      totalCents: 0,
      paidCents: 300,
      leftCents: -300,
      balances: [],
    })
  })
})
