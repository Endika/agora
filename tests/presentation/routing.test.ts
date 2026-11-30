import { describe, it, expect, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import {
  composeHref,
  editHref,
  parseRoute,
  proposalHref,
  openAgora,
  openCompose,
  openEdit,
  privacyHref,
  useRoute,
} from '@/presentation/routing'

const SLUG = 'demoag01'
const ID = '018f4b2c-0000-7000-8000-000000000001'

describe('parseRoute', () => {
  it('reconoce las seis rutas', () => {
    expect(parseRoute('')).toEqual({ kind: 'home' })
    expect(parseRoute('#/privacy')).toEqual({ kind: 'privacy', slug: null })
    expect(parseRoute(`#/g/${SLUG}`)).toEqual({ kind: 'board', slug: SLUG })
    expect(parseRoute(`#/g/${SLUG}/nueva`)).toEqual({ kind: 'compose', slug: SLUG })
    expect(parseRoute(`#/g/${SLUG}/p/${ID}`)).toEqual({
      kind: 'proposal',
      slug: SLUG,
      proposalId: ID,
    })
    expect(parseRoute(`#/g/${SLUG}/p/${ID}/editar`)).toEqual({
      kind: 'edit',
      slug: SLUG,
      proposalId: ID,
    })
  })

  it('la nota de privacidad se lee con o sin ágora, y el ágora viaja en la dirección', () => {
    // Which of the two ballot modes governs is half of "who can see this", so the notice has to
    // know which agora it is being read from. The slug-less form stays, and still means "no agora".
    expect(parseRoute(`#/g/${SLUG}/privacidad`)).toEqual({ kind: 'privacy', slug: SLUG })
    expect(privacyHref(SLUG)).toBe(`#/g/${SLUG}/privacidad`)
    expect(privacyHref(null)).toBe('#/privacy')
    expect(parseRoute(`#/g/NOPE/privacidad`)).toEqual({ kind: 'home' })
  })

  it('cae a home ante basura', () => {
    expect(parseRoute('#/g/NOPE')).toEqual({ kind: 'home' })
    expect(parseRoute(`#/g/${SLUG}/p/nope`)).toEqual({ kind: 'home' })
    expect(parseRoute(`#/g/${SLUG}/nueva/nueva`)).toEqual({ kind: 'home' })
  })
})

describe('las direcciones y la barra del navegador', () => {
  it('cada open deja una dirección que vuelve a parsearse igual', () => {
    openAgora(SLUG)
    expect(parseRoute(window.location.hash)).toEqual({ kind: 'board', slug: SLUG })

    openCompose(SLUG)
    expect(window.location.hash).toBe(composeHref(SLUG))
    expect(parseRoute(window.location.hash)).toEqual({ kind: 'compose', slug: SLUG })

    openEdit(SLUG, ID)
    expect(window.location.hash).toBe(editHref(SLUG, ID))
    expect(parseRoute(window.location.hash)).toEqual({ kind: 'edit', slug: SLUG, proposalId: ID })
  })

  it('el enlace a una propuesta es la ruta de esa propuesta', () => {
    expect(parseRoute(proposalHref(SLUG, ID))).toEqual({
      kind: 'proposal',
      slug: SLUG,
      proposalId: ID,
    })
  })

  it('reads only the whole address, nothing before or after it', () => {
    for (const suffix of ['', '/privacidad', '/nueva', `/p/${ID}`, `/p/${ID}/editar`]) {
      expect(parseRoute(`x#/g/${SLUG}${suffix}`)).toEqual({ kind: 'home' })
      expect(parseRoute(`#/g/${SLUG}${suffix}/x`)).toEqual({ kind: 'home' })
    }
  })
})

describe('useRoute', () => {
  it('follows the address bar, and stops listening once gone', () => {
    window.location.hash = ''
    const remove = vi.spyOn(window, 'removeEventListener')
    const { result, unmount } = renderHook(() => useRoute())
    expect(result.current).toEqual({ kind: 'home' })

    act(() => {
      window.location.hash = `#/g/${SLUG}`
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    })
    expect(result.current).toEqual({ kind: 'board', slug: SLUG })

    unmount()
    expect(remove).toHaveBeenCalledWith('hashchange', expect.any(Function))
    remove.mockRestore()
  })
})
