import type { VoteValue } from '@/domain/entities/Proposal'
import type {
  AgoraPreview,
  BoardRepository,
  BoardSnapshot,
  Comment,
  DeleteResult,
  HistoryEntry,
  Identity,
  NewProposal,
} from '@/domain/repositories/BoardRepository'
import { notAParticipant, refused } from '@/domain/repositories/BoardRepository'
import { sortProposals } from '@/domain/services/ProposalSorter'
import { KEPT_AGORAS, type BoardStore } from '@/infrastructure/persistence/BoardStore'

/**
 * The egress lever, as a decorator.
 *
 * A read serves the cached snapshot and asks the server only for its version — tens of bytes. When
 * the version moved it fetches the delta, never the whole board again. A write applies its own
 * result locally, so nobody refetches a board to see something they just did.
 */
export class CachingBoardRepository implements BoardRepository {
  constructor(
    private readonly remote: BoardRepository,
    private readonly store: BoardStore,
  ) {}

  async getBoard(slug: string): Promise<BoardSnapshot> {
    const cached = await this.store.load(slug)
    if (!cached) return this.fetchFull(slug)

    // With a snapshot in hand, no network failure should reach the UI: the board opens offline, which is
    // the whole point of keeping it on the device. Being removed from the agora is not one of those
    // failures, and swallowing it kept a board on screen that the device no longer has any claim to —
    // readable for ever, offline, long after the group had taken the name out. So that one refusal is
    // let through, and the copy goes with it: the UI already reads it as "this phone has not joined".
    try {
      const version = await this.remote.getVersion(slug)
      if (version === cached.version) return cached

      const delta = await this.remote.getBoardSince(slug, cached.version)
      const merged = merge(cached, delta)
      await this.keep(slug, merged)
      return merged
    } catch (cause) {
      if (notAParticipant(cause)) {
        await this.store.forget(slug)
        throw cause
      }
      return cached
    }
  }

  async getBoardSince(slug: string, since: string): Promise<BoardSnapshot> {
    return this.remote.getBoardSince(slug, since)
  }

  async getVersion(slug: string): Promise<string> {
    return this.remote.getVersion(slug)
  }

  private async fetchFull(slug: string): Promise<BoardSnapshot> {
    const snapshot = await this.remote.getBoard(slug)
    await this.keep(slug, snapshot)
    return snapshot
  }

  private async keep(slug: string, snapshot: BoardSnapshot): Promise<void> {
    await this.store.save(slug, snapshot)
    const slugs = await this.store.slugs()
    for (const old of slugs.slice(0, Math.max(0, slugs.length - KEPT_AGORAS))) {
      await this.store.forget(old)
    }
  }

  /**
   * After a write, refresh the cache from the delta the server already owes us. This is one call,
   * not a board fetch, and it is what makes the UI show your own action without a round trip.
   *
   * By the time it runs the write has landed or been queued, so a dead network here is not the write
   * failing: the cached version stays behind and the next read fetches the delta. A refusal still throws.
   */
  private async refresh(slug: string): Promise<void> {
    const cached = await this.store.load(slug)
    // Stryker disable next-line ConditionalExpression: without it cached.version throws inside the try and is swallowed the same way
    if (!cached) return
    try {
      const delta = await this.remote.getBoardSince(slug, cached.version)
      await this.keep(slug, merge(cached, delta))
    } catch (cause) {
      if (refused(cause)) throw cause
    }
  }

  private async slugOf(proposalId: string): Promise<string | null> {
    for (const slug of await this.store.slugs()) {
      const snapshot = await this.store.load(slug)
      if (snapshot?.proposals.some((p) => p.id === proposalId)) return slug
    }
    return null
  }

  private async afterProposalWrite(proposalId: string): Promise<void> {
    const slug = await this.slugOf(proposalId)
    // Stryker disable next-line ConditionalExpression: refresh finds no cached board for a null slug and does nothing
    if (slug) await this.refresh(slug)
  }

  async createAgora(input: {
    name: string
    creatorName: string
    ballotOpen: boolean
  }): Promise<Identity> {
    return this.remote.createAgora(input)
  }

  async preview(slug: string): Promise<AgoraPreview> {
    return this.remote.preview(slug)
  }

  async claim(input: { slug: string; participantId: string }): Promise<Identity> {
    const identity = await this.remote.claim(input)
    // A different identity sees a different board: its own vote, its own permissions.
    await this.store.forget(input.slug)
    return identity
  }

  async addParticipant(input: { slug: string; name: string }): Promise<Identity> {
    const identity = await this.remote.addParticipant(input)
    await this.store.forget(input.slug)
    return identity
  }

  async deleteAgora(input: { slug: string; confirmName: string }): Promise<DeleteResult> {
    const result = await this.remote.deleteAgora(input)
    if (result.ok) await this.store.forget(input.slug)
    return result
  }

  async createProposal(input: { slug: string } & NewProposal): Promise<string> {
    const id = await this.remote.createProposal(input)
    await this.refresh(input.slug)
    return id
  }

  async updateProposal(input: { proposalId: string } & Partial<NewProposal>): Promise<void> {
    await this.remote.updateProposal(input)
    await this.afterProposalWrite(input.proposalId)
  }

  async castVote(input: { proposalId: string; round: number; value: VoteValue }): Promise<void> {
    await this.remote.castVote(input)
    await this.afterProposalWrite(input.proposalId)
  }

  async reopenProposal(proposalId: string): Promise<void> {
    await this.remote.reopenProposal(proposalId)
    await this.afterProposalWrite(proposalId)
  }

  async closeProposal(input: { proposalId: string; reason: string }): Promise<void> {
    await this.remote.closeProposal(input)
    await this.afterProposalWrite(input.proposalId)
  }

  async completeProposal(input: { proposalId: string; actualCents: number | null }): Promise<void> {
    await this.remote.completeProposal(input)
    await this.afterProposalWrite(input.proposalId)
  }

  async addThread(input: {
    threadId: string
    proposalId: string
    commentId: string
    body: string
  }): Promise<void> {
    await this.remote.addThread(input)
    await this.afterProposalWrite(input.proposalId)
  }

  async addComment(input: { commentId: string; threadId: string; body: string }): Promise<void> {
    await this.remote.addComment(input)
  }

  async threadComments(input: { slug: string; threadId: string }): Promise<Comment[]> {
    // Not cached: it is asked for exactly when someone opens a thread, and it is small.
    return this.remote.threadComments(input)
  }

  async setThreadResolved(input: { threadId: string; resolved: boolean }): Promise<void> {
    await this.remote.setThreadResolved(input)
  }

  async setExpenseShare(input: { proposalId: string; optedIn: boolean }): Promise<void> {
    await this.remote.setExpenseShare(input)
    await this.afterProposalWrite(input.proposalId)
  }

  async addPayment(input: { id: string; proposalId: string; cents: number }): Promise<void> {
    await this.remote.addPayment(input)
    await this.afterProposalWrite(input.proposalId)
  }

  async removePayment(paymentId: string): Promise<void> {
    await this.remote.removePayment(paymentId)
  }

  async history(input: { slug: string; limit?: number }): Promise<HistoryEntry[]> {
    // Not cached: asked for exactly when somebody opens it.
    return this.remote.history(input)
  }

  async attachImage(input: {
    id: string
    proposalId: string
    path: string
    thumbPath: string
    width: number
    height: number
    bytes: number
  }): Promise<void> {
    await this.remote.attachImage(input)
    await this.afterProposalWrite(input.proposalId)
  }
}

/** A fresh row replaces the cached one with its id, or joins the end when it is new. */
function upsertById<T extends { id: string }>(cached: readonly T[], fresh: readonly T[]): T[] {
  const rows = [...cached]
  for (const row of fresh) {
    const at = rows.findIndex((r) => r.id === row.id)
    if (at === -1) rows.push(row)
    else rows[at] = row
  }
  return rows
}

/** Nothing is ever hard-deleted except a whole agora, so a delta needs no tombstones. */
function merge(cached: BoardSnapshot, delta: BoardSnapshot): BoardSnapshot {
  const seen = new Set(cached.history.map((h) => h.id))
  const history = [...cached.history, ...delta.history.filter((h) => !seen.has(h.id))]

  return {
    version: delta.version,
    group: delta.group,
    me: delta.me,
    participants: delta.participants.length > 0 ? delta.participants : cached.participants,
    // Sorted here too: a merged snapshot is what the UI renders, and the order is part of the spec.
    proposals: sortProposals(upsertById(cached.proposals, delta.proposals)),
    threads: upsertById(cached.threads, delta.threads),
    history: history.slice(-50),
  }
}
