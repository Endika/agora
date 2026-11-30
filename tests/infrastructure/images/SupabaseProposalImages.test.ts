import { describe, it, expect, vi } from 'vitest'
import { SupabaseProposalImages } from '@/infrastructure/images/SupabaseProposalImages'
import { InMemoryBoardRepository } from '@/infrastructure/persistence/InMemoryBoardRepository'
import type { AgoraClient } from '@/infrastructure/persistence/SupabaseClient'
import { recordingRepository } from '../support/recordingRepository'

vi.mock('@/infrastructure/images/compressImage', () => ({
  compressImage: async () => ({
    full: { blob: new Blob(['f'.repeat(9)]), width: 800, height: 600 },
    thumb: { blob: new Blob(['t']), width: 400, height: 300 },
  }),
}))

function storage(fail?: { message: string }) {
  const uploads: { at: string; blob: Blob; options: unknown }[] = []
  const client = {
    storage: {
      from: (bucket: string) => {
        expect(bucket).toBe('agora-images')
        return {
          upload: async (at: string, blob: Blob, options: unknown) => {
            uploads.push({ at, blob, options })
            return { error: fail ?? null }
          },
        }
      },
    },
  } as unknown as AgoraClient
  return { client: Promise.resolve(client), uploads }
}

/**
 * A client that cannot be used. Reaching for it is the failure: the Supabase module is downloaded
 * lazily, so anything that runs during render has to work without it.
 */
const unusableClient = new Proxy(
  {},
  {
    get() {
      throw new Error('urlFor reached for the Supabase client')
    },
  },
) as unknown as Promise<AgoraClient>

describe('SupabaseProposalImages.urlFor', () => {
  it('builds the public URL without touching the client', () => {
    const images = new SupabaseProposalImages(
      unusableClient,
      new InMemoryBoardRepository(),
      'https://abc.supabase.co',
    )

    expect(images.urlFor('demoag01/p1/img.webp')).toBe(
      'https://abc.supabase.co/storage/v1/object/public/agora-images/demoag01/p1/img.webp',
    )
  })
})

describe('SupabaseProposalImages uploads', () => {
  const prepared = {
    full: new Blob(['full']),
    thumb: new Blob(['t']),
    width: 800,
    height: 600,
    bytes: 4,
    previewUrl: 'blob:x',
  }

  it('prepares both sizes and a preview of the thumbnail', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:preview')
    const images = new SupabaseProposalImages(storage().client, recordingRepository().repo, 'u')

    const result = await images.prepare(new Blob(['x']))

    expect(result).toMatchObject({ width: 800, height: 600, bytes: 9, previewUrl: 'blob:preview' })
    expect(await result.thumb.text()).toBe('t')
  })

  it('uploads the full image and its thumbnail once, cached for a year, then records them', async () => {
    const { client, uploads } = storage()
    const { repo, calls } = recordingRepository()

    await new SupabaseProposalImages(client, repo, 'u').attach({
      slug: 's',
      proposalId: 'p',
      prepared,
    })

    const options = { contentType: 'image/webp', cacheControl: '31536000', upsert: false }
    expect(uploads.map((u) => [u.at.replace(/[0-9a-f-]{36}/, 'ID'), u.blob, u.options])).toEqual([
      ['s/p/ID.webp', prepared.full, options],
      ['s/p/ID-t.webp', prepared.thumb, options],
    ])
    expect(calls).toEqual([
      {
        method: 'attachImage',
        input: {
          id: uploads[0]!.at.slice(4, -5),
          proposalId: 'p',
          path: uploads[0]!.at,
          thumbPath: uploads[1]!.at,
          width: 800,
          height: 600,
          bytes: 4,
        },
      },
    ])
  })

  it('records nothing when an upload fails', async () => {
    const failure = { message: 'quota' }
    const { client, uploads } = storage(failure)
    const { repo, calls } = recordingRepository()

    await expect(
      new SupabaseProposalImages(client, repo, 'u').attach({
        slug: 's',
        proposalId: 'p',
        prepared,
      }),
    ).rejects.toBe(failure)
    expect(uploads).toHaveLength(1)
    expect(calls).toEqual([])
  })
})
