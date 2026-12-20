import { describe, expect, it } from 'vitest'
import { listReadiness, type ListEntry } from './list-readiness'

const ready: ListEntry<string> = { record: 'shop', runs: true, held: [] }
const vague: ListEntry<string> = { record: 'key', runs: true, held: [{ reason: 'Too vague to sign.', offer: 'clearer' }] }
const signed: ListEntry<string> = { record: 'portal', runs: false, why: '“portal”: Does not apply to this record', held: [] }

describe('listReadiness', () => {
  it('runs on the ready records, leaving out those a disable holds on and those the view leaves out', () => {
    expect(listReadiness([ready, vague, signed], false)).toEqual({ on: ['shop'] })
  })

  it('holds the action back with why and its offers when a disable leaves it none to run on', () => {
    expect(listReadiness([vague, signed], false)).toEqual({ on: [], blocked: { reasons: ['Too vague to sign.', '“portal”: Does not apply to this record'], offers: [{ offer: 'clearer', record: 'key' }] } })
  })

  it('leaves the view to decide when none is ready and no disable holds', () => {
    expect(listReadiness([signed], false)).toEqual({ on: [] })
  })

  it('with all, runs only once every record is ready', () => {
    expect(listReadiness([ready, { ...ready, record: 'portal' }], true)).toEqual({ on: ['shop', 'portal'] })
    expect(listReadiness([ready, vague], true)).toEqual({ on: [], blocked: { reasons: ['Too vague to sign.'], offers: [{ offer: 'clearer', record: 'key' }] } })
    expect(listReadiness([ready, signed], true)).toEqual({ on: [], blocked: { reasons: ['“portal”: Does not apply to this record'], offers: [] } })
  })

  it('names each reason once and offers each action once per record', () => {
    const twice: ListEntry<string> = { record: 'other', runs: true, held: [{ reason: 'Too vague to sign.', offer: 'clearer' }, { reason: 'No owner.', offer: 'clearer' }] }
    expect(listReadiness([vague, twice], false).blocked).toEqual({ reasons: ['Too vague to sign.', 'No owner.'], offers: [{ offer: 'clearer', record: 'key' }, { offer: 'clearer', record: 'other' }] })
  })

  it('looks enabled only when every reason is a disable that only explains', () => {
    const unlisted: ListEntry<string> = { record: 'aliases', runs: true, held: [{ reason: 'Not written yet.', looksEnabled: true }] }
    expect(listReadiness([ready, unlisted], true).blocked).toEqual({ reasons: ['Not written yet.'], offers: [], looksEnabled: true })
    expect(listReadiness([unlisted, vague], true).blocked?.looksEnabled).toBeUndefined()
    expect(listReadiness([unlisted, signed], true).blocked?.looksEnabled).toBeUndefined()
  })
})
