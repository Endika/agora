import { describe, it, expect, vi, afterEach } from 'vitest'
import { BrowserOnlineDetector, FakeOnlineDetector } from '@/infrastructure/network/OnlineDetector'

describe('BrowserOnlineDetector', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'onLine')
  })

  it('reads the browser hint, and calls back on both events until unsubscribed', () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    expect(BrowserOnlineDetector.isOnline()).toBe(false)

    const listener = vi.fn()
    const stop = BrowserOnlineDetector.onChange(listener)
    window.dispatchEvent(new Event('offline'))
    window.dispatchEvent(new Event('online'))
    stop()
    window.dispatchEvent(new Event('online'))
    window.dispatchEvent(new Event('offline'))

    expect(listener).toHaveBeenCalledTimes(2)
  })
})

describe('FakeOnlineDetector', () => {
  it('starts online, and tells its listeners about every change until they leave', () => {
    const network = new FakeOnlineDetector()
    const listener = vi.fn()
    expect(network.isOnline()).toBe(true)

    const stop = network.onChange(listener)
    network.goOffline()
    expect(network.isOnline()).toBe(false)
    network.goOnline()
    expect(network.isOnline()).toBe(true)
    stop()
    network.goOffline()

    expect(listener).toHaveBeenCalledTimes(2)
  })
})
