import { afterEach, describe, expect, it } from 'vitest'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import { setAppLocale } from '../../locale/active-locale'
import recorded from '../testing/built-in-views-meta.json' with { type: 'json' }
import { translatedView } from './translated-views'

// Recorded with the events schema renamed to `outbox`, so Activity's table is `outbox.history`.
const resources = Object.fromEntries((recorded.resources as unknown as ResourceModel[]).map((model) => [model.name, model]))
const views = Object.fromEntries((recorded.views as unknown as ViewModel[]).map((view) => [view.resource, view]))
const translated = (name: string) => translatedView(views[name]!, resources[name])
const titles = (view: ViewModel) => view.layout.map((item) => (item as { title?: string }).title)
const labels = (view: ViewModel) => Object.fromEntries(Object.entries(view.fields).map(([name, hints]) => [name, hints.label]))

afterEach(() => setAppLocale(undefined))

describe('translatedView of the lists Protobase adds', () => {
  it('gives the English the server sends, text for text', () => {
    for (const name of ['failed_jobs', 'record_history', 'record_comments', 'effect_dead_letters', 'sync_issues', 'sync_log', 'mail_unsubscribes', 'mail_feedback']) expect(translated(name)).toEqual(views[name])
  })

  it('puts Failed jobs in Dutch: names, help, labels, sections and actions', () => {
    setAppLocale('nl')
    const view = translated('failed_jobs')
    expect(view.names).toEqual({ singular: 'Mislukte taak', plural: 'Mislukte taken' })
    expect(view.help).toMatch(/^Taken die al hun pogingen/)
    expect(labels(view)).toEqual({ name: 'Taak', error: 'Laatste fout', attempts: 'Pogingen', failed_at: 'Mislukt', created_at: 'In de wachtrij gezet', key: 'Sleutel', payload: 'Gegevens', output: 'Foutdetails' })
    expect(titles(view)).toEqual(['Fout', 'Taak', undefined])
    expect(view.actions.map((action) => [action.label, action.confirm])).toEqual([
      ['Opnieuw proberen', 'Deze taak vanaf nu nog één keer uitvoeren?'],
      ['Verwijderen', 'Deze taak verwijderen? Hij wordt niet meer uitgevoerd.'],
    ])
  })

  it('puts Activity in Dutch, whatever schema keeps its changes', () => {
    setAppLocale('nl')
    const view = translated('record_history')
    expect(view.names).toEqual({ singular: 'Wijziging', plural: 'Activiteit' })
    expect(view.help).toMatch(/^Elke wijziging/)
    expect(labels(view)).toEqual({
      resource: 'Onderdeel', record_key: 'Record', operation: 'Bewerking', before: 'Ervoor', after: 'Erna', actor_id: 'Door', via: 'Via', actor_roles: 'Handelend als',
      database_role: 'Databaserol', changed: 'Gewijzigde velden', transaction: 'Transactie', at: 'Wanneer',
    })
    expect(view.fields.operation?.valueLabels).toEqual({ create: 'Aangemaakt', update: 'Gewijzigd', delete: 'Verwijderd', undelete: 'Teruggezet' })
    expect(titles(view)).toEqual(['Wijziging', 'Ervoor en erna', undefined])
  })

  it('puts Comments in Dutch', () => {
    setAppLocale('nl')
    const view = translated('record_comments')
    expect(view.names).toEqual({ singular: 'Opmerking', plural: 'Opmerkingen' })
    expect(view.help).toMatch(/^Elke opmerking/)
    expect(labels(view)).toEqual({ resource: 'Onderdeel', record_key: 'Record', author_id: 'Door', body: 'Opmerking', mentions: 'Vermeldingen', created_at: 'Wanneer' })
    expect(titles(view)).toEqual(['Opmerking', undefined])
  })

  it('puts Dead letters in Dutch: names, help, labels, sections and actions', () => {
    setAppLocale('nl')
    const view = translated('effect_dead_letters')
    expect(view.names).toEqual({ singular: 'Onbestelbare wijziging', plural: 'Onbestelbare wijzigingen' })
    expect(view.help).toMatch(/^Wijzigingen die een effect/)
    expect(labels(view)).toEqual({ effect: 'Effect', key: 'Record', error: 'Laatste fout', attempts: 'Pogingen', failed_at: 'Mislukt', before: 'Ervoor', after: 'Erna' })
    expect(titles(view)).toEqual(['Fout', 'Wijziging', undefined])
    expect(view.actions.map((action) => [action.label, action.confirm])).toEqual([
      ['Opnieuw proberen', 'Deze wijziging vanaf nu nog één keer uitvoeren?'],
      ['Verwijderen', 'Deze onbestelbare wijziging verwijderen? Ze wordt niet meer uitgevoerd.'],
    ])
  })

  it('puts Sync issues and Sync log in Dutch, their values too', () => {
    setAppLocale('nl')
    const issues = translated('sync_issues')
    expect(issues.names).toEqual({ singular: 'Synchronisatieprobleem', plural: 'Synchronisatieproblemen' })
    expect(issues.help).toMatch(/^Wijzigingen van hier die het andere systeem ook wijzigde/)
    expect(labels(issues)).toEqual({
      resource: 'Onderdeel', kind: 'Wat', record_key: 'Recordsleutel', record_url: 'Record', field: 'Veld', remote_key: 'Id daar', reason: 'Reden', old_value: 'Ervoor', new_value: 'Waarde hier', source_value: 'Waarde daar',
      changed_by: 'Gebruikers-id', changed_by_name: 'Gewijzigd door', changed_at: 'Gewijzigd', source_by: 'Daar gewijzigd door', source_at: 'Daar gewijzigd', opened_at: 'Sinds',
    })
    expect(issues.fields.kind!.valueLabels).toEqual({
      conflict: 'Aan beide kanten gewijzigd', invalid: 'Waarde geweigerd', forbidden: 'Niet toegestaan', gone: 'Record bestaat niet meer', failing: 'Mislukt steeds', not_taken: 'Rij niet overgenomen', stopped: 'Synchronisatie gestopt',
    })
    expect(titles(issues)).toEqual(['Wat er is gebeurd', 'Waarden', undefined])
    const log = translated('sync_log')
    expect(log.names).toEqual({ singular: 'Synchronisatiegebeurtenis', plural: 'Synchronisatielogboek' })
    expect(log.help).toMatch(/^Wat er gebeurde met elke wijziging van hier/)
    expect(labels(log)).toEqual({
      at: 'Wanneer', system: 'Systeem', source: 'Bron', event: 'Wat', resource: 'Onderdeel', record_key: 'Recordsleutel', record_url: 'Record', field: 'Veld', remote_key: 'Id daar', old_value: 'Ervoor', new_value: 'Waarde hier', source_value: 'Waarde daar',
      actor: 'Gebruikers-id', actor_name: 'Wie', attempt: 'Poging', transaction: 'Transactie', refusal: 'Waarom geweigerd', reason: 'Reden',
    })
    expect(log.fields.event!.valueLabels).toEqual({
      sent: 'Verstuurd', accepted: 'Geaccepteerd', refused: 'Geweigerd', held: 'Wacht', conflict: 'Aan beide kanten gewijzigd', kept_ours: 'Waarde hier behouden', kept_theirs: 'Waarde daar overgenomen', same: 'Al gelijk', over: 'Conflict voorbij',
      lost: 'Record daar verwijderd', withdrawn: 'Ingetrokken', ignored: 'Genegeerd', not_taken: 'Rij niet overgenomen', stopped: 'Synchronisatie gestopt', recovered: 'Synchronisatie werkt weer',
    })
    expect(log.fields.refusal!.valueLabels).toEqual({ invalid: 'Waarde geweigerd', forbidden: 'Niet toegestaan', gone: 'Record bestaat niet meer', failing: 'Mislukt steeds' })
    expect(titles(log)).toEqual(['Wat er is gebeurd', 'Waarden', undefined])
  })

  it('puts Unsubscribes in Dutch', () => {
    setAppLocale('nl')
    const view = translated('mail_unsubscribes')
    expect(view.names).toEqual({ singular: 'Afmelding', plural: 'Afmeldingen' })
    expect(view.help).toMatch(/^Iedereen die zich heeft afgemeld/)
    expect(labels(view)).toEqual({ recipient: 'Ontvanger', topic: 'Onderwerp', created_at: 'Afgemeld' })
    expect(titles(view)).toEqual(['Afmelding'])
  })

  it('puts Mail feedback in Dutch, its values too', () => {
    setAppLocale('nl')
    const view = translated('mail_feedback')
    expect(view.names).toEqual({ singular: 'Mailfeedback', plural: 'Mailfeedback' })
    expect(view.help).toMatch(/^Elke bounce en spamklacht/)
    expect(view.fields.type!.valueLabels).toEqual({ bounce: 'Bounce', complaint: 'Klacht' })
    expect(view.fields.bounce_type!.valueLabels).toEqual({ hard: 'Hard', soft: 'Zacht' })
    expect(titles(view)).toEqual(['Feedback', 'Bericht'])
  })

  it("leaves an app's own resource over a table named history as it is", () => {
    setAppLocale('nl')
    expect(translatedView(views.record_history!, { ...resources.record_history!, name: 'audit_log' })).toEqual(views.record_history)
  })
})
