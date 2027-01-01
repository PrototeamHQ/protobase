import type { Db } from '../../db/connection'
import { vatRates } from '../builders/vat'
import { DAY, windowEnd, windowStart } from '../calendar'
import { copyRows } from '../copy'
import { countries, currencies } from '../data/reference'
import { iso, row } from '../format'
import type { World } from '../world'
import { seedAuthOrganizations } from '../auth-organizations'

export const seedReference = async (sql: Db, world: World) => {
  const createdAt = iso(windowStart - 5 * 365 * DAY)
  await copyRows(sql, 'core.countries (code, name, eu_member)', countries.map((country) => row(...country)))
  await copyRows(sql, 'core.currencies (code, name, symbol, decimals)', currencies.map((currency) => row(...currency)))
  await copyRows(
    sql,
    'core.organizations (id, name, slug, country_code, currency_code, created_at, updated_at)',
    world.orgs.map((org) => row(org.id, org.name, org.slug, org.country, 'EUR', createdAt, createdAt)),
  )
  await copyRows(sql, 'core.tax_rates (organization_id, name, rate, is_default)', world.orgs.map((org) => row(org.id, 'Standard', vatRates[org.country], true)))
  // The seeded quotes, orders and invoices take the order's ordinal for their number, so a new one continues after the last.
  const years = Array.from({ length: new Date(windowEnd).getUTCFullYear() - new Date(windowStart).getUTCFullYear() + 1 }, (_, index) => new Date(windowStart).getUTCFullYear() + index)
  const series = [['quotes', 'QUO-'], ['orders', 'SO-'], ['invoices', 'INV-']] as const
  await copyRows(sql, 'core.number_series (organization_id, name, year, prefix, last_number)', world.orgs.flatMap((org) => years.flatMap((year) => series.map(([name, prefix]) => row(org.id, name, year, prefix, org.orderCount)))))
  await seedAuthOrganizations(sql, world.orgs)
  await copyRows(
    sql,
    'core.users (id, organization_id, email, name, role, active, created_at, updated_at)',
    world.orgs.flatMap((org) => org.users.map((user) => row(user.id, org.id, user.email, user.name, user.role, true, createdAt, createdAt))),
  )
}
