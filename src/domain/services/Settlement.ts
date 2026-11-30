import { Money } from '@/domain/value-objects/Money'

export interface Payment {
  id: string
  participantId: string
  cents: number
  createdAt: string
}

export interface Balance {
  participantId: string
  /** What this person owes: the total split between whoever is in. */
  shareCents: number
  paidCents: number
  /** Positive: still to pay. Negative: they put in more than their share. */
  leftCents: number
}

export interface Settlement {
  totalCents: number
  paidCents: number
  leftCents: number
  balances: Balance[]
}

/**
 * What each person owes and what they have already put in.
 *
 * The model is the one a group actually uses: a total, the people it is split between, and payments made
 * against your own share — so "I put in 100 of my 500" is a fact the app can state, rather than something
 * you work out from a list of transactions.
 *
 * The split is cent-exact through `Money.splitInto`: the remainder is handed out one cent at a time, so the
 * shares always add back up to the total.
 */
const sumCents = (payments: Payment[]): number =>
  payments.reduce((sum, payment) => sum + payment.cents, 0)

export function settle(input: {
  totalCents: number | null
  optedIn: string[]
  payments: Payment[]
}): Settlement {
  const { totalCents, optedIn, payments } = input
  const total = totalCents ?? 0
  // Payments from people who are not in the split still count towards the total: somebody paying for the
  // group is a favour, not an accounting error.
  const paidCents = sumCents(payments)
  const balances =
    totalCents === null || optedIn.length === 0 ? [] : shareOut(totalCents, optedIn, payments)
  return { totalCents: total, paidCents, leftCents: total - paidCents, balances }
}

function shareOut(totalCents: number, optedIn: string[], payments: Payment[]): Balance[] {
  const shares = Money.fromCents(totalCents).splitInto(optedIn.length)
  return optedIn.map((participantId, index) => {
    const shareCents = shares[index]!.cents
    const paidCents = sumCents(
      payments.filter((payment) => payment.participantId === participantId),
    )
    return { participantId, shareCents, paidCents, leftCents: shareCents - paidCents }
  })
}
