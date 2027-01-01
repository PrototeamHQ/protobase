import type { Db } from '../../db/connection'
import { DAY, windowStart } from '../calendar'
import { copyRows } from '../copy'
import { aislesPerZone, binsPerAisle, zones } from '../data/layout'
import { iso, row } from '../format'
import type { World } from '../world'

const createdAt = iso(windowStart - 4 * 365 * DAY)
const label = (prefix: string, number: number) => `${prefix}_${String(number).padStart(2, '0')}`

function* warehouseRows(world: World) {
  for (const org of world.orgs) {
    for (const warehouse of org.warehouses) yield row(warehouse.id, org.id, warehouse.code, warehouse.name, warehouse.city, warehouse.country, createdAt, createdAt)
  }
}

// Depth-first, matching the offsets in data/layout.ts.
function* locationRows(world: World) {
  for (const org of world.orgs) {
    for (const warehouse of org.warehouses) {
      const root = warehouse.code.toLowerCase().replace('-', '_')
      let id = warehouse.firstLocationId
      const location = (path: string, code: string, name: string) => row(id++, org.id, warehouse.id, path, code, name, createdAt, createdAt)
      for (let zone = 0; zone < zones; zone++) {
        const letter = String.fromCharCode(65 + zone)
        const zoneLabel = `zone_${letter.toLowerCase()}`
        yield location(`${root}.${zoneLabel}`, letter, `Zone ${letter}`)
        for (let aisle = 1; aisle <= aislesPerZone; aisle++) {
          const aisleLabel = label('aisle', aisle)
          const code = `${letter}-${String(aisle).padStart(2, '0')}`
          yield location(`${root}.${zoneLabel}.${aisleLabel}`, code, `Zone ${letter} / Aisle ${aisle}`)
          for (let bin = 1; bin <= binsPerAisle; bin++) {
            yield location(`${root}.${zoneLabel}.${aisleLabel}.bin_${bin}`, `${code}-${bin}`, `Zone ${letter} / Aisle ${aisle} / Bin ${bin}`)
          }
        }
      }
    }
  }
}

export const seedWarehouses = async (sql: Db, world: World) => {
  await copyRows(sql, 'inventory.warehouses (id, organization_id, code, name, city, country_code, created_at, updated_at)', warehouseRows(world))
  await copyRows(sql, 'inventory.locations (id, organization_id, warehouse_id, path, code, name, created_at, updated_at)', locationRows(world))
}
