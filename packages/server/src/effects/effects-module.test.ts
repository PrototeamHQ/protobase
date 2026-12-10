import { describe, expect, it } from 'vitest'
import { effect, f, resource, type ResourceModel } from '@protobase/schema'
import { resourceTriggers } from '../changes/capture-sql'
import { moduleDifference } from '../schema-modules/module-difference'
import { neededModules } from '../schema-modules/needed-modules'
import { effectsModule } from './effects-module'

const dns = effect.each({ name: 'domain_dns', on: ['target'], delete: () => undefined })
const domains = resource('domains').table('domains').fields({ id: f.integer(), target: f.text(), secret: f.text().optional().sensitive() }).primaryKey((r) => r.id)
const targets = (models: ResourceModel[], events?: { schema: string }) => neededModules({ models, views: [], jobs: [], signIn: false, ...(events && { events }) })

describe('the effects module', () => {
  it('is needed with the change capture and the jobs schema once a resource has effects', () => {
    expect(Object.keys(targets([domains.toModel()]))).toEqual([])
    expect(Object.keys(targets([domains.effects([dns]).toModel()]))).toEqual(['jobs', 'changes', 'effects'])
  })

  it("writes the triggers that refuse a truncate and keep the deletes, with capture()'s arguments, in the schema events names", () => {
    const model = domains.effects([dns]).toModel()
    const written = moduleDifference(effectsModule, targets([model], { schema: 'events' }).effects!, undefined).sql!
    expect(written).toContain('create table if not exists "effects"."pending"')
    expect(written).toContain(`if current_setting('events.capture', true) is distinct from 'off' then`)
    expect(written).toContain(
      `-- The triggers that refuse a truncate and keep the deletes of a table with effects of domains.\ndrop trigger if exists "domains_effects_truncate" on "domains";\ncreate trigger "domains_effects_truncate" before truncate on "domains" for each statement execute function "effects"."refuse_truncate"();\ndrop trigger if exists "domains_effects_deletes" on "domains";\ncreate trigger "domains_effects_deletes" after delete on "domains" for each row execute function "effects"."capture_deletes"('domains', '{"id","target"}', '{"secret"}');`,
    )
    // capture()'s own triggers take the same arguments, so the two write the same outbox row.
    expect(resourceTriggers(model)[0]!.args).toEqual(['domains', '{"id","target"}', '{"secret"}'])
  })

  it('drops the triggers of a resource that no longer has effects', () => {
    const first = moduleDifference(effectsModule, targets([domains.effects([dns]).toModel()]).effects!, undefined)
    const other = resource('others').table('others').fields({ id: f.integer(), name: f.text() }).primaryKey((r) => r.id).effects([effect.each({ name: 'other_dns', on: ['name'], delete: () => undefined })])
    const dropped = moduleDifference(effectsModule, targets([domains.toModel(), other.toModel()]).effects!, first.model)
    expect(dropped.sql).toContain('drop trigger if exists "domains_effects_truncate" on "domains";\ndrop trigger if exists "domains_effects_deletes" on "domains";')
  })
})
