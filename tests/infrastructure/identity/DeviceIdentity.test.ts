import { describe, it, expect, beforeEach } from 'vitest'
import { DeviceIdentity } from '@/infrastructure/identity/DeviceIdentity'

// The key is who this phone is in every agora: renaming it would make every member a stranger.
const KEY = 'agora:deviceToken'

describe('DeviceIdentity', () => {
  beforeEach(() => localStorage.clear())

  it('makes a token once and keeps answering with it', () => {
    const first = DeviceIdentity.token()

    expect(first).toMatch(/^[0-9a-f-]{36}$/)
    expect(DeviceIdentity.token()).toBe(first)
    expect(localStorage.getItem(KEY)).toBe(first)
  })

  it('answers with the token an earlier visit stored', () => {
    localStorage.setItem(KEY, 'stored-token')

    expect(DeviceIdentity.token()).toBe('stored-token')
  })
})
