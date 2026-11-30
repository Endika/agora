import { describe, it, expect } from 'vitest'
import { parseEuros } from '@/presentation/components/expense/money'

describe('parseEuros', () => {
  it('takes an amount the way people type it, spaces and comma included', () => {
    expect(parseEuros(' 12,5 ')).toBe(1250)
  })
})
