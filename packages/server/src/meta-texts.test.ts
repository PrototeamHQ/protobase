import { describe, expect, it } from 'vitest'
import { localeTranslations, translations } from '@protobase/layout'
import { f, resource, view } from '@protobase/schema'
import { namespaceTexts, translatedResource, translatedView } from './meta-texts'

const tasks = resource('tasks')
  .table('tasks')
  .fields({ id: f.integer(), title: f.text() })
  .primaryKey((r) => r.id)
  .checks({ tasks_parked_by_hand: { label: '{title} waits for a day.' }, tasks_lane: { label: 'Pick a lane.' } })
  .toModel()

const texts = translations({
  en: { resources: { tasks: { checks: { tasks_parked_by_hand: { label: '{title} waits for a day, so it stays parked.' } } } } },
  nl: { resources: { tasks: { checks: { tasks_parked_by_hand: { label: '{title} wacht op een dag, dus blijft geparkeerd.' } } } } },
})

describe('translatedResource', () => {
  it("gives a check's label in the reader's language as the message itself, its values left for the app to fill", () => {
    expect(translatedResource(tasks, texts, 'nl').checks).toEqual({ tasks_parked_by_hand: { label: '{title} wacht op een dag, dus blijft geparkeerd.' }, tasks_lane: { label: 'Pick a lane.' } })
  })

  it('leaves a resource without checks as it is', () => {
    const plain = { ...tasks, checks: undefined }
    expect(translatedResource(plain, texts, 'nl')).toBe(plain)
  })
})

describe('translatedView', () => {
  it("gives an icon format's label in the reader's language, and leaves one the translations lack as written", () => {
    const shaped = resource('tasks').table('tasks').fields({ id: f.integer(), unshaped: f.boolean(), waiting: f.boolean() }).primaryKey((r) => r.id)
    const shown = view<typeof shaped>('tasks')
      .fields((r) => ({ unshaped: r.unshaped.format('icon', { icon: 'circle-help', label: 'Not shaped yet' }), waiting: r.waiting.format('icon', { icon: 'bell', label: 'Waiting' }) }))
      .toModel()
    const dutch = translations({ nl: { resources: { tasks: { fields: { unshaped: { iconLabel: 'Nog niet gevormd' } } } } } })
    expect(translatedView(shown, dutch, 'nl').fields).toMatchObject({ unshaped: { iconLabel: 'Nog niet gevormd' }, waiting: { iconLabel: 'Waiting' } })
  })
})

describe('namespaceTexts', () => {
  const namespaced = localeTranslations({ nl: { translation: { today: 'Vandaag' }, invoices: { send: 'Verstuur', paid: 'Betaald' } } })

  it("gives every message of one namespace in a language, the default namespace's by their bare keys", () => {
    expect(namespaceTexts(namespaced, 'nl', 'invoices')).toEqual({ locale: 'nl', messages: { 'invoices:send': 'Verstuur', 'invoices:paid': 'Betaald' } })
    expect(namespaceTexts(namespaced, 'nl', 'translation')).toEqual({ locale: 'nl', messages: { today: 'Vandaag' } })
  })

  it('gives nothing for a namespace the texts lack', () => {
    expect(namespaceTexts(namespaced, 'nl', 'orders')).toBeUndefined()
  })
})
