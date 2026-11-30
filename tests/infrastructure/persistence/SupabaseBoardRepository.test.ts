import { readFileSync, readdirSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { SupabaseBoardRepository } from '@/infrastructure/persistence/SupabaseBoardRepository'
import type { AgoraClient } from '@/infrastructure/persistence/SupabaseClient'

type Call = { name: string; args: Record<string, unknown> }
type Reply = { data?: unknown; error?: { message: string; code: string } }

const IDENTITY = { ok: true, slug: 'slug1234', participant_id: 'p1' }
const BOARD = {
  version: 'v1',
  group: { id: 'g', slug: 'slug1234', name: 'Casa', ballotOpen: true },
  me: { id: 'p1', name: 'Ane' },
  participants: [],
  proposals: [],
  threads: [],
  history: [],
}
const ENTRY = {
  id: 'h',
  proposalId: null,
  participantId: null,
  type: 't',
  description: 'd',
  createdAt: 'c',
}

function harness(replies: Record<string, Reply | Reply[]> = {}) {
  const calls: Call[] = []
  const client = {
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      const queued = replies[name]
      const reply = Array.isArray(queued) ? queued.shift() : queued
      return Promise.resolve({ data: reply?.data ?? null, error: reply?.error ?? null })
    },
  } as unknown as AgoraClient
  let slugs = 0
  const repo = new SupabaseBoardRepository(
    Promise.resolve(client),
    () => 'tok',
    () => `slug${++slugs}`,
  )
  return { repo, calls }
}

const T = 'tok'
type Repo = SupabaseBoardRepository
const CONTRACT: [string, (r: Repo) => Promise<unknown>, Record<string, unknown>][] = [
  ['get_agora_preview', (r) => r.preview('s'), { p_slug: 's' }],
  [
    'claim_participant',
    (r) => r.claim({ slug: 's', participantId: 'p' }),
    { p_slug: 's', p_participant: 'p', p_device_token: T },
  ],
  [
    'add_participant',
    (r) => r.addParticipant({ slug: 's', name: 'Ane' }),
    { p_slug: 's', p_name: 'Ane', p_device_token: T },
  ],
  [
    'delete_group',
    (r) => r.deleteAgora({ slug: 's', confirmName: 'Casa' }),
    { p_device_token: T, p_slug: 's', p_confirm_name: 'Casa' },
  ],
  ['get_board_version', (r) => r.getVersion('s'), { p_slug: 's' }],
  ['get_board', (r) => r.getBoard('s'), { p_slug: 's', p_device_token: T }],
  [
    'get_board_since',
    (r) => r.getBoardSince('s', 'v0'),
    { p_slug: 's', p_device_token: T, p_since: 'v0' },
  ],
  [
    'create_proposal',
    (r) => r.createProposal({ slug: 's', title: 't' } as Parameters<Repo['createProposal']>[0]),
    { p_device_token: T, p_slug: 's', p_payload: { title: 't' } },
  ],
  [
    'update_proposal',
    (r) => r.updateProposal({ proposalId: 'x', title: 't' }),
    { p_device_token: T, p_proposal: 'x', p_payload: { title: 't' } },
  ],
  [
    'cast_vote',
    (r) => r.castVote({ proposalId: 'x', round: 2, value: 'up' }),
    { p_device_token: T, p_proposal: 'x', p_round: 2, p_value: 'up' },
  ],
  ['reopen_proposal', (r) => r.reopenProposal('x'), { p_device_token: T, p_proposal: 'x' }],
  [
    'close_proposal',
    (r) => r.closeProposal({ proposalId: 'x', reason: 'r' }),
    { p_device_token: T, p_proposal: 'x', p_reason: 'r' },
  ],
  [
    'complete_proposal',
    (r) => r.completeProposal({ proposalId: 'x', actualCents: 120 }),
    { p_device_token: T, p_proposal: 'x', p_actual_cents: 120 },
  ],
  [
    'add_thread',
    (r) => r.addThread({ threadId: 'th', proposalId: 'x', commentId: 'c', body: 'b' }),
    { p_device_token: T, p_thread: 'th', p_proposal: 'x', p_comment: 'c', p_body: 'b' },
  ],
  [
    'add_comment',
    (r) => r.addComment({ commentId: 'c', threadId: 'th', body: 'b' }),
    { p_device_token: T, p_comment: 'c', p_thread: 'th', p_body: 'b' },
  ],
  [
    'get_thread_comments',
    (r) => r.threadComments({ slug: 's', threadId: 'th' }),
    { p_slug: 's', p_device_token: T, p_thread: 'th' },
  ],
  [
    'set_thread_resolved',
    (r) => r.setThreadResolved({ threadId: 'th', resolved: true }),
    { p_device_token: T, p_thread: 'th', p_resolved: true },
  ],
  [
    'set_expense_share',
    (r) => r.setExpenseShare({ proposalId: 'x', optedIn: true }),
    { p_device_token: T, p_proposal: 'x', p_opted_in: true },
  ],
  [
    'add_payment',
    (r) => r.addPayment({ id: 'pay', proposalId: 'x', cents: 500 }),
    { p_device_token: T, p_id: 'pay', p_proposal: 'x', p_cents: 500 },
  ],
  ['remove_payment', (r) => r.removePayment('pay'), { p_device_token: T, p_id: 'pay' }],
  ['get_history', (r) => r.history({ slug: 's' }), { p_slug: 's', p_device_token: T, p_limit: 50 }],
  [
    'attach_image',
    (r) =>
      r.attachImage({
        id: 'i',
        proposalId: 'x',
        path: 'a.webp',
        thumbPath: 'a.thumb.webp',
        width: 800,
        height: 600,
        bytes: 9000,
      }),
    {
      p_device_token: T,
      p_id: 'i',
      p_proposal: 'x',
      p_path: 'a.webp',
      p_thumb_path: 'a.thumb.webp',
      p_width: 800,
      p_height: 600,
      p_bytes: 9000,
    },
  ],
]

const REPLIES: Record<string, Reply> = {
  get_agora_preview: { data: { slug: 's', name: 'Casa', participants: [] } },
  claim_participant: { data: IDENTITY },
  add_participant: { data: IDENTITY },
  delete_group: { data: { ok: true, storage_paths: [] } },
  get_board_version: { data: { version: 'v7', proposals: 3 } },
  get_board: { data: BOARD },
  get_board_since: { data: BOARD },
  create_proposal: { data: 'id' },
  get_thread_comments: { data: [] },
  get_history: { data: [ENTRY] },
}

/** Every parameter list the migrations give each agora function, overloads included. */
function sqlSignatures(): Map<string, Set<string>> {
  const dir = 'supabase/migrations'
  const signatures = new Map<string, Set<string>>()
  for (const file of readdirSync(dir).sort()) {
    const sql = readFileSync(`${dir}/${file}`, 'utf8')
    for (const m of sql.matchAll(/function agora\.(\w+)\s*\(([^)]*)\)\s*returns/gi)) {
      const params = [...m[2]!.matchAll(/\b(p_\w+)/g)].map((p) => p[1]!).sort()
      const known = signatures.get(m[1]!) ?? new Set<string>()
      signatures.set(m[1]!, known.add(params.join(',')))
    }
  }
  return signatures
}

describe('SupabaseBoardRepository', () => {
  it('is usable before its client exists, and calls it once it does', async () => {
    const calls: string[] = []
    let arrive: (client: AgoraClient) => void = () => {}
    const client = new Promise<AgoraClient>((resolve) => {
      arrive = resolve
    })

    // Constructed against a client that has not been downloaded yet: this is what lets the cached
    // board paint before @supabase/supabase-js has arrived.
    const repo = new SupabaseBoardRepository(
      client,
      () => 'device-token',
      () => 'slug1234',
    )
    const pending = repo.getVersion('abcd1234')
    expect(calls).toEqual([])

    arrive({
      rpc: (name: string) => {
        calls.push(name)
        return Promise.resolve({ data: { version: 'v7', proposals: 3 }, error: null })
      },
    } as unknown as AgoraClient)

    expect(await pending).toBe('v7')
    expect(calls).toEqual(['get_board_version'])
  })

  it.each(CONTRACT)('calls %s with exactly its parameters', async (name, call, args) => {
    const { repo, calls } = harness(REPLIES)
    await call(repo)
    expect(calls).toEqual([{ name, args }])
  })

  it('names only functions and parameters the migrations define', async () => {
    const signatures = sqlSignatures()
    const { repo, calls } = harness({ ...REPLIES, create_group: { data: IDENTITY } })
    await repo.createAgora({ name: 'Casa', creatorName: 'Ane', ballotOpen: false })
    for (const [, call] of CONTRACT) await call(repo)

    const mismatches = calls.filter(
      ({ name, args }) => !signatures.get(name)?.has(Object.keys(args).sort().join(',')),
    )
    expect(mismatches).toEqual([])
  })

  it('hands back what the server answered, in the shape the app uses', async () => {
    const { repo } = harness({
      ...REPLIES,
      create_proposal: { data: 42 },
      delete_group: [
        { data: { ok: true, storage_paths: [] } },
        { data: { ok: false, error: 'name_mismatch' } },
      ],
    })

    expect(await repo.claim({ slug: 's', participantId: 'p' })).toEqual({
      slug: 'slug1234',
      participantId: 'p1',
    })
    expect(await repo.addParticipant({ slug: 's', name: 'Ane' })).toEqual({
      slug: 'slug1234',
      participantId: 'p1',
    })
    expect(await repo.createProposal({ slug: 's' } as Parameters<Repo['createProposal']>[0])).toBe(
      '42',
    )
    expect(await repo.history({ slug: 's', limit: 5 })).toEqual([ENTRY])
    expect(await repo.deleteAgora({ slug: 's', confirmName: 'Casa' })).toEqual({ ok: true })
    expect(await repo.deleteAgora({ slug: 's', confirmName: 'x' })).toEqual({
      ok: false,
      error: 'name_mismatch',
    })
  })

  it('creates an agora under a fresh slug, retrying a taken one twice at most', async () => {
    const taken = { error: { message: 'taken', code: 'PT409' } }
    const { repo, calls } = harness({ create_group: [taken, taken, { data: IDENTITY }] })

    const identity = await repo.createAgora({ name: 'Casa', creatorName: 'Ane', ballotOpen: true })

    expect(identity).toEqual({ slug: 'slug1234', participantId: 'p1' })
    expect(calls.map((c) => c.args.p_slug)).toEqual(['slug1', 'slug2', 'slug3'])
    expect(calls[0]).toEqual({
      name: 'create_group',
      args: {
        p_name: 'Casa',
        p_slug: 'slug1',
        p_creator_name: 'Ane',
        p_device_token: T,
        p_ballot_open: true,
      },
    })

    const always = harness({ create_group: [taken, taken, taken, { data: IDENTITY }] })
    await expect(
      always.repo.createAgora({ name: 'Casa', creatorName: 'Ane', ballotOpen: true }),
    ).rejects.toMatchObject({ message: 'taken', code: 'PT409' })
    expect(always.calls).toHaveLength(3)
  })

  it('passes any other server error on with its code, without retrying', async () => {
    const { repo, calls } = harness({
      create_group: { error: { message: 'nope', code: 'PT403' } },
    })

    await expect(
      repo.createAgora({ name: 'Casa', creatorName: 'Ane', ballotOpen: true }),
    ).rejects.toMatchObject({ message: 'nope', code: 'PT403' })
    expect(calls).toHaveLength(1)
  })
})
