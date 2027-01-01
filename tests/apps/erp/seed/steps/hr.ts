import type { Db } from '../../db/connection'
import { DAY, windowEnd } from '../calendar'
import { copyRows } from '../copy'
import { locales } from '../data/names'
import { isoDate, money, row } from '../format'
import { int, pick, rngAt } from '../rng'
import { employeesPerOrg, type World } from '../world'

const departments = { SAL: 'Sales', FIN: 'Finance', WHS: 'Warehouse', ADM: 'Administration', PUR: 'Purchasing' }
const codes = Object.keys(departments) as (keyof typeof departments)[]
const managers = 3

function* employees(world: World) {
  for (const org of world.orgs) {
    const locale = locales[org.country]
    for (let k = 0; k < employeesPerOrg; k++) {
      const rand = rngAt(org.seed + 8, k)
      const [surname, firstName] = [pick(rand, locale.surnames), pick(rand, locale.firstNames)]
      const managerId = k < managers ? null : org.employeeFirstId + int(rand, 0, managers - 1)
      const hired = isoDate(windowEnd - int(rand, 30, 15 * 365) * DAY)
      const department = pick(rand, codes)
      yield { id: org.employeeFirstId + k, orgId: org.id, surname, firstName, department, hired, salary: money(int(rand, 2_800_000, 9_500_000)), managerId, active: rand() < 0.92 }
    }
  }
}

function* payrollRows(world: World) {
  for (const e of employees(world)) yield row(e.id, e.orgId, `${e.surname}, ${e.firstName}`.toUpperCase(), e.department, e.hired, e.salary, e.managerId, e.active ? 'Y' : 'N')
}

function* staffRows(world: World) {
  for (const e of employees(world)) yield row(e.id, e.orgId, `${e.firstName} ${e.surname}`, departments[e.department], e.hired, e.managerId, e.active ? 'active' : 'left')
}

// The same people twice: in the payroll's old table and in the staff module's.
export const seedHr = async (sql: Db, world: World) => {
  await copyRows(sql, 'hr."EMP_MASTER" ("EMP_ID", "ORGANIZATION_ID", "EMP_NAME", "DEPT_CD", "HIRE_DT", "SAL_AMT", "MGR_ID", "ACTIVE_FLG")', payrollRows(world))
  await copyRows(sql, 'hr.employees (id, organization_id, name, department, hired_at, manager_id, status)', staffRows(world))
}
