import { describe, it, expect } from 'vitest'
import { Money } from '@/domain/value-objects/Money'

describe('Money', () => {
  it('rejects negative amounts', () => {
    expect(() => Money.fromEuros(-1)).toThrow(/non-negative/)
  })
  it('rejects more than 2 decimals', () => {
    expect(() => Money.fromEuros(1.234)).toThrow(/2 decimals/)
  })
  it('rejects amounts above 999_999.99', () => {
    expect(() => Money.fromEuros(1_000_000)).toThrow(/maximum/)
  })
  it('stores integer cents', () => {
    expect(Money.fromEuros(12.34).cents).toBe(1234)
  })
  it('splits 100.00 among 3 without losing a cent (criterion 11)', () => {
    const parts = Money.fromEuros(100).splitInto(3)
    expect(parts.map((m) => m.cents)).toEqual([3334, 3333, 3333])
    expect(parts.reduce((sum, m) => sum + m.cents, 0)).toBe(10000)
  })
  it.each([
    ['NaN euros', () => Money.fromEuros(NaN), /finite/],
    ['infinite euros', () => Money.fromEuros(Infinity), /finite/],
    ['fractional cents', () => Money.fromCents(1.5), /invalid cents/],
    ['negative cents', () => Money.fromCents(-1), /invalid cents/],
    ['cents over the cap', () => Money.fromCents(100_000_000), /maximum/],
    ['a split into nobody', () => Money.fromCents(100).splitInto(0), /positive/],
    ['a split into half a person', () => Money.fromCents(100).splitInto(1.5), /positive/],
  ])('rejects %s', (_, make, message) => {
    expect(make).toThrow(message)
  })

  it('takes both ends of the range', () => {
    expect(Money.fromEuros(0).cents).toBe(0)
    expect(Money.fromEuros(999_999.99).cents).toBe(99_999_999)
    expect(Money.fromCents(99_999_999).cents).toBe(99_999_999)
    expect(
      Money.fromCents(0)
        .splitInto(2)
        .map((m) => m.cents),
    ).toEqual([0, 0])
  })
})
