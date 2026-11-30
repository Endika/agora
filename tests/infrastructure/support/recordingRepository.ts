import type { BoardRepository } from '@/domain/repositories/BoardRepository'

export interface Recorded {
  method: string
  input: unknown
}

/**
 * A repository that writes down every call and answers through `reply`, which may throw to stand in for
 * a dead network or a refusal. Unanswered calls resolve to undefined.
 */
export function recordingRepository(
  reply: (method: string, input: unknown) => unknown = () => undefined,
): { repo: BoardRepository; calls: Recorded[] } {
  const calls: Recorded[] = []
  const repo = new Proxy({} as BoardRepository, {
    get:
      (_, method: string) =>
      async (input: unknown, ...rest: unknown[]) => {
        calls.push({ method, input: rest.length ? [input, ...rest] : input })
        return reply(method, input)
      },
  })
  return { repo, calls }
}
