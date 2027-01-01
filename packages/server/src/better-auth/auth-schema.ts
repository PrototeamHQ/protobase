import type { AdminAuth } from './create-auth'
import { allModules } from './names/modules-on'
import { recordedSteps } from './store/offline/baseline-store'
import { keptModule } from './store/offline/store-model'
import { stepRecordSql, stepsSql } from './store/migration-sql'
import { appliedSteps, hadOf } from './store/step-record'
import { renderSteps, type Had } from './store/steps/render'
import { migrationNames, organizationsInput } from './store/steps/step'
import { plainStoreDb } from './store/store-db'
import { storeNames, type StoreNames } from './store/store-names'

// The admin store is versioned: each module's steps ship with Protobase (`store/steps`), and `auth_steps` records each
// part of a step applied. Writing the next migration reads that record. The server reads the record of migrations
// instead (`checkMigrationRecord`).

// The parts of the modules that are on that the store lacks, each followed by its row in `auth_steps`.
const pendingSql = (auth: AdminAuth, names: StoreNames, had: Had) => {
  const rendered = renderSteps(migrationNames(names), names.names.modules, had, organizationsInput(auth.organizations?.options))
  return rendered.length === 0 ? [] : [stepsSql(names, rendered)]
}

/**
 * The SQL that brings the admin store to this version of Protobase: the parts of the modules that are on it has not
 * applied, each followed by its row in `auth_steps`; for a store without that table, the table first. `undefined` when
 * the store is current.
 */
export const authSchemaMigration = async (auth: AdminAuth) => {
  const names = storeNames(auth)
  const db = plainStoreDb(auth)
  const applied = await appliedSteps(db, names)
  if (applied !== undefined) {
    const parts = pendingSql(auth, names, hadOf(applied))
    return parts.length === 0 ? undefined : parts.join('\n\n')
  }
  return [stepRecordSql(names), ...pendingSql(auth, names, hadOf([]))].join('\n\n')
}

/**
 * The modules the config turns off whose steps the store has, each at its last step, which a project's first snapshot
 * keeps: the store has their tables. Read from `auth_steps`.
 */
export const keptStoreModules = async (auth: AdminAuth) => {
  const names = storeNames(auth)
  const db = plainStoreDb(auth)
  const recorded = recordedSteps((await appliedSteps(db, names)) ?? [])
  return allModules.filter((module) => !names.names.modules.includes(module) && recorded[module] !== undefined).map((module) => keptModule(names, module, recorded[module]!))
}
