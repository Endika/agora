import { describe, it, expect } from 'vitest'
import i18next from 'i18next'
import { errorMessage } from '@/presentation/errorMessage'
import { ImagesNotAttached } from '@/domain/ports/ProposalImages'
import { VisitedAgorasWriteFailed } from '@/domain/ports/VisitedAgorasStore'

const t = i18next.t.bind(i18next)

describe('errorMessage', () => {
  it('recognises a lost network', () => {
    expect(errorMessage(new TypeError('Failed to fetch'), t)).toBe(
      'Sin conexión: se enviará cuando vuelvas a tenerla.',
    )
  })

  it('says the proposal is saved when only its images failed, and how many', () => {
    expect(errorMessage(new ImagesNotAttached(2, new Error('storage said no')), t)).toBe(
      'La propuesta está guardada, pero 2 imágenes no se han podido subir. Puedes añadirlas editando la propuesta.',
    )
  })

  it('names the visited-agoras list instead of falling back to the generic write failure', () => {
    expect(errorMessage(new VisitedAgorasWriteFailed(new Error('quota')), t)).toBe(
      'No se ha podido actualizar la lista de ágoras de este dispositivo.',
    )
  })

  it('does not promise to send later what was never queued', () => {
    expect(errorMessage(new TypeError('Failed to fetch'), t, 'write')).toBe(
      'Sin conexión: hace falta para esto. Inténtalo cuando vuelvas a tenerla.',
    )
    expect(errorMessage(new TypeError('Failed to fetch'), t, 'read')).toBe(
      'Sin conexión: hace falta para esto. Inténtalo cuando vuelvas a tenerla.',
    )
  })

  it('says a failed read could not be loaded, not that it could not be saved', () => {
    expect(errorMessage(new Error('relation does not exist'), t, 'read')).toBe(
      'No se ha podido cargar. Inténtalo otra vez.',
    )
  })

  it.each([
    ['only the creator may do that', 'errors.creatorOnly'],
    ['stale round', 'errors.staleRound'],
    ['name taken', 'errors.nameTaken'],
    ['at most 10 images per proposal', 'errors.imageLimit'],
    ['at least 10 characters', 'errors.closeReason'],
    ['only an approved proposal can be completed', 'errors.notCompleted'],
  ])('words "%s" as %s', (message, key) => {
    expect(errorMessage(new Error(message), t)).toBe(t(key))
  })

  it.each(['PT400', 'PT403', 'PT404', 'PT409', 'PT429'])(
    'words an unfamiliar %s by its code',
    (code) => {
      expect(errorMessage(Object.assign(new Error('?'), { code }), t)).toBe(t(`errors.${code}`))
    },
  )

  it('does not word a code it does not know, nor one that is not text', () => {
    for (const code of ['PT500', 403]) {
      expect(errorMessage(Object.assign(new Error('?'), { code }), t)).toBe(t('errors.generic'))
    }
  })

  it('names the image limit when that is why the images failed', () => {
    const cause = new ImagesNotAttached(2, new Error('at most 10 images per proposal'))
    expect(errorMessage(cause, t)).toBe(t('errors.imageLimit'))
  })
})
