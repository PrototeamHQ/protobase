import { describe, expect, it } from 'vitest'
import { readFilterErrors, sampledReadFilterErrors } from './sampled-read-filter'
import { field, model, models } from './testing/models'

const errors = (source: string, resource = 'subscriptions', within = models) => sampledReadFilterErrors(within, within[resource]!, source)

describe('readFilterErrors', () => {
  it("takes a view's own filter as the API reads it, a slot as no value", () => {
    const check = (source: string) => readFilterErrors(models, models.subscriptions!, source)
    expect(check('related(plan, plans.id, (seats > 2))')).toEqual([])
    expect(check('related(plan, plans.id, (seats > {{seats}}))')).toHaveLength(1)
  })
})

describe('sampledReadFilterErrors', () => {
  it('takes related() ANDed with the rest, its subfilter, order and slots checked against the resource it reads', () => {
    expect(errors('status = "active" AND related(plan, plans.id, (seats > 2))')).toEqual([])
    expect(errors('related(plan, plans.id, (seats > {{seats}}), "name asc", 5)')).toEqual([])
    expect(errors('related(id, subscriptions.id, (related(plan, plans.id, (name = "{{name}}"))))')).toEqual([])
  })

  it('checks the rest as any filter, its slots standing in for values', () => {
    expect(errors('status = "{{status}}"')).toEqual([])
    expect(errors('nope = 1')).toEqual([expect.stringContaining('nope')])
  })

  it('refuses a term that names what the models do not have, or two fields that do not meet', () => {
    expect(errors('related(plan, prices.id)')).toEqual(['related(plan, prices.id): unknown resource "prices"'])
    expect(errors('related(plan, plans.code)')).toEqual(['related(plan, plans.code): "code" is no filterable field of plans'])
    expect(errors('related(status, plans.id)')).toEqual(['related(status, plans.id): subscriptions.status and plans.id hold no keys of one resource'])
    expect(errors('related(plan, plans.seats)')).toEqual(['related(plan, plans.seats): subscriptions.plan and plans.seats hold no keys of one resource'])
    expect(errors('related(plan, plans.id, (nope = 1))')).toEqual([expect.stringMatching(/^related\(plan, plans\.id\): .*nope/)])
    expect(errors('related(plan, plans.id, (seats > 1), "nope asc", 5)')).toEqual([expect.stringMatching(/^related\(plan, plans\.id\) order: .*nope/)])
  })

  it('refuses a term that is not ANDed at the top, as the API does', () => {
    expect(errors('NOT related(plan, plans.id, (seats > 2))')).toEqual([])
    expect(errors('NOT related(plan, prices.id)')).toEqual(['related(plan, prices.id): unknown resource "prices"'])
    expect(errors('status = "active" OR related(plan, plans.id)')).toEqual(["related() only works in a list's filter, ANDed with the rest"])
  })

  it('reads a JSON list of keys of the resource the field points at', () => {
    const within = { ...models, bundles: model('bundles', [field('id', 'integer'), field('plans', 'json')]) }
    expect(errors('related(id, bundles.plans)', 'plans', within)).toEqual([])
  })
})
