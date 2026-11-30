import { describe, it, expect } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { useAction } from '@/presentation/useAction'

const t = i18next.t.bind(i18next)

function deferred() {
  let settle: (fail?: Error) => void = () => {}
  const promise = new Promise<void>((resolve, reject) => {
    settle = (fail) => (fail ? reject(fail) : resolve())
  })
  return { promise, settle }
}

describe('useAction', () => {
  it('holds each key while its write is in the air, and says what landed under it', async () => {
    const { result } = renderHook(() => useAction())
    const vote = deferred()
    let after = 0

    act(() =>
      result.current.run(
        () => vote.promise,
        () => after++,
        'Voted',
        'card-1',
      ),
    )
    expect(result.current.pendingFor('card-1')).toBe(true)
    expect(result.current.pendingFor('card-2')).toBe(false)

    await act(async () => vote.settle())
    expect(result.current.pendingFor('card-1')).toBe(false)
    expect(result.current.doneFor('card-1')).toBe('Voted')
    expect(after).toBe(1)
  })

  it('files a write with no key under the default one, and needs no callback', async () => {
    const { result } = renderHook(() => useAction())

    await act(async () => result.current.run(() => Promise.resolve(), undefined, 'Saved'))

    expect(result.current.doneFor()).toBe('Saved')
    expect(result.current.error).toBeNull()
  })

  it('forgets a key’s last result when it writes again, and leaves other keys alone', async () => {
    const { result } = renderHook(() => useAction())
    await act(async () => result.current.run(() => Promise.resolve(), undefined, 'A', 'a'))
    await act(async () => result.current.run(() => Promise.resolve(), undefined, 'B', 'b'))

    const again = deferred()
    act(() => result.current.run(() => again.promise, undefined, 'A2', 'a'))

    expect(result.current.doneFor('a')).toBeNull()
    expect(result.current.doneFor('b')).toBe('B')
    await act(async () => again.settle())
  })

  it('keeps a key held until every write under it has landed', async () => {
    const { result } = renderHook(() => useAction())
    const first = deferred()
    const second = deferred()
    act(() => result.current.run(() => first.promise, undefined, undefined, 'k'))
    act(() => result.current.run(() => second.promise, undefined, undefined, 'k'))

    await act(async () => first.settle())
    expect(result.current.pendingFor('k')).toBe(true)
    await act(async () => second.settle())
    expect(result.current.pendingFor('k')).toBe(false)
  })

  it('words a failure for a person, and clears it on the next attempt', async () => {
    const { result } = renderHook(() => useAction())
    const failing = deferred()
    act(() => result.current.run(() => failing.promise))
    await act(async () => failing.settle(new Error('the vote is closed')))
    expect(result.current.error).toBe(t('errors.voteClosed'))

    const next = deferred()
    act(() => result.current.run(() => next.promise))
    expect(result.current.error).toBeNull()
    expect(result.current.pendingFor()).toBe(true)
    await act(async () => next.settle())
    await waitFor(() => expect(result.current.pendingFor()).toBe(false))
  })
})
