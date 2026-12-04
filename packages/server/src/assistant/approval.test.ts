import { describe, expect, it } from 'vitest'
import { approvalCard, clickedAnswer, endedCard } from './approval'

describe('approvalCard', () => {
  it('shows the request with the labels given, and loses its buttons once it ended', () => {
    const card = approvalCard({ title: 'Apply the plan?', badge: '3 credits', approveLabel: 'Approve · 3 credits', rejectLabel: 'Cancel', tone: 'info' })
    expect(card).toMatchObject({ type: 'card', title: 'Apply the plan?', badge: '3 credits', tone: 'info', actions: [{ id: 'approve', label: 'Approve · 3 credits', style: 'primary' }, { id: 'reject', label: 'Cancel' }] })
    const ended = endedCard(card, 'approved')
    expect(ended).toMatchObject({ id: card.id, note: 'Approved.' })
    expect(ended).not.toHaveProperty('actions')
  })
})

describe('clickedAnswer', () => {
  const expiresAt = '2026-11-29T12:10:00.000Z'
  it('answers the button clicked before the expiry, expired from then, and nothing for another button', () => {
    expect(clickedAnswer('approve', expiresAt, new Date('2026-11-29T12:09:59Z'))).toBe('approved')
    expect(clickedAnswer('reject', expiresAt, new Date('2026-11-29T12:09:59Z'))).toBe('rejected')
    expect(clickedAnswer('approve', expiresAt, new Date('2026-11-29T12:10:00Z'))).toBe('expired')
    expect(clickedAnswer('something-else', expiresAt, new Date('2026-11-29T12:00:00Z'))).toBeUndefined()
  })
})
