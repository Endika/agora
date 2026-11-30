import { describe, it, expect } from 'vitest'
import { notAParticipant, refused } from '@/domain/repositories/BoardRepository'

const coded = (code: unknown, message = 'x') => Object.assign(new Error(message), { code })

describe('telling a refusal from a dead network', () => {
  it.each([
    ['a PT4xx code', coded('PT409'), true],
    ['another server code', coded('PT500'), false],
    ['a code with PT4 in the middle', coded('XPT4'), false],
    ['a code that is not a string', coded(409), false],
    ['no code at all', new Error('Failed to fetch'), false],
    ['nothing', null, false],
  ])('treats %s as refused: %s', (_, cause, expected) => {
    expect(refused(cause)).toBe(expected)
  })

  it.each([
    ['PT403', coded('PT403'), true],
    ['the message, in any case', new Error('Unknown Participant'), true],
    ['a bare string message', 'unknown participant', true],
    ['another refusal', coded('PT409', 'vote closed'), false],
    ['nothing', null, false],
  ])('reads %s as no longer a participant: %s', (_, cause, expected) => {
    expect(notAParticipant(cause)).toBe(expected)
  })
})
