import { describe, expect, it } from 'vitest'
import { equipment } from './index'
import { equipment as resource, equipmentJobs } from './modules/equipment/config'

type Fields = Record<string, { meta: { nullable: boolean; readOnly: boolean } } | null>
const required = ({ state }: { state: { fields?: Fields } }) =>
  Object.entries(state.fields ?? {}).filter(([, field]) => field && !field.meta.nullable && !field.meta.readOnly).map(([name]) => name)

describe('equipment', () => {
  it('needs the companies it is installed at and the products it was sold as', () => {
    expect(equipment().manifest.requirements).toMatchObject([{ module: 'contacts' }, { module: 'products' }])
  })

  it('asks for a company and a make alone, as an old type plate may not show the rest', () => {
    expect(required(resource)).toEqual(['company_id', 'make'])
  })

  it('asks for a job what was done and when', () => {
    expect(required(equipmentJobs)).toEqual(['equipment_id', 'kind', 'done_on'])
  })
})
