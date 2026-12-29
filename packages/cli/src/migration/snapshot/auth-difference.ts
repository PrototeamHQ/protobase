import { forgetStepsSql, keepSql, missingDefaultSql, restoredKeysSql, latestSteps, nameChanges, resolveNames, offlineStepsMigration, retiredNames, revivalCheckSql, stepRecordOf, storeModel, unwatchSql, type KeptModule, type LastSteps, type ModuleId, type OffChoice, type SnapshotStore, type StoreModel } from '@protobase/server/internal/migrations'
import type { AuthTarget } from './auth-target'
import { keptAfter, moduleChanges } from './module-changes'
import { sameJson } from './same-json'
import { snapshotFile, type Snapshot } from './snapshot-file'

/** Each module's last step in a model. */
export const lastStepsOf = (model: StoreModel): LastSteps => Object.fromEntries(Object.entries(model.modules).map(([module, entry]) => [module, entry!.lastStep]))

// The model without the modules the config turns off, which `moduleChanges` names.
const stillOn = (model: StoreModel, target: AuthTarget): StoreModel => ({
  ...model,
  modules: Object.fromEntries(Object.entries(model.modules).filter(([module]) => target.names.names.modules.includes(module as ModuleId))),
})

// The snapshot's model with the modules it kept that the config turns on again, under the names they were kept with.
const withRevived = (snapshot: Snapshot, before: StoreModel, target: AuthTarget): StoreModel => {
  const revived = snapshot.decisions.modules.kept.filter(({ module }) => target.names.names.modules.includes(module))
  return { ...before, modules: { ...before.modules, ...Object.fromEntries(revived.map(({ module, step, tables }) => [module, { lastStep: step, tables }])) } }
}

// The config's model with the snapshot's modules still on too, so the columns a module turned off added to the tables
// of those still on keep their names to compare, and a kept module turned on again at the step it was kept at.
const widerModel = (snapshot: Snapshot, before: StoreModel, target: AuthTarget) => {
  const modules = [...new Set([...(Object.keys(before.modules) as ModuleId[]), ...target.names.names.modules])]
  const names = resolveNames({ ...target.names.names.input, modules })
  return stillOn(storeModel({ ...target.names, names }, snapshotStore(snapshot)!.lastSteps), target)
}

/**
 * What the config asks of the auth store that Protobase's steps cannot write, one line each: sign-in turned off while
 * the snapshot has the store, or a name or type the store has changed of a module that stays on or of a kept one
 * turned on again. None when the steps can bring it there.
 */
export const authRefusals = (snapshot: Snapshot | undefined, target: AuthTarget | undefined) => {
  const before = snapshot?.model.auth
  if (!before) return []
  if (!target) return [`sign-in is off while ${snapshotFile} has the auth store, and turning it off is not supported yet`]
  return nameChanges(stillOn(withRevived(snapshot, before, target), target), widerModel(snapshot, before, target)).map((change) => `the auth store's ${change}`)
}

/** The line that asks for the default organization, as organizations `state`: turn on, or were on. */
export const defaultRefusal = (state: string) =>
  `organizations.default is not set, and organizations ${state}: give the config the organization that stands in while they are off, such as default: { id: 'main', name: 'Main', slug: 'main' }`

/**
 * What the config lacks of organizations, one line each: the default organization, as they turn on for the first time
 * or are off after being on, which stands in for every one while they are off; organizations that stay on do without
 * it. And the role of the users there already, as they turn on for the first time over a store that may hold users,
 * which each becomes a member of the default organization with.
 */
export const organizationRefusals = (snapshot: Snapshot | undefined, target: AuthTarget) => {
  const everOn = snapshot?.decisions.organizations.everOn ?? false
  if (!target.organizationsOn && !everOn) return []
  const store = snapshotStore(snapshot)
  const firstOn = target.organizationsOn && store?.lastSteps.organizations === undefined
  if (!target.organizations && target.organizationsOn && !firstOn) return []
  if (!target.organizations) return [defaultRefusal(target.organizationsOn ? 'turn on' : 'were on')]
  // A new store with its own user table holds no users yet.
  const usersThere = store !== undefined || target.names.users.keyTable !== undefined || externalUser(snapshot, target)
  if (firstOn && usersThere && target.organizations.existingUsersRole === undefined) return ['organizations.existingUsersRole is not set, and organizations turn on: name the app role every user there already holds in the default organization']
  return []
}

/**
 * The store as the snapshot has it, for the steps after its own: each module's last step, a kept one's included, so a
 * module turned on again goes on from it; `undefined` when it has none.
 */
export const snapshotStore = (snapshot: Snapshot | undefined): SnapshotStore | undefined => {
  const before = snapshot?.model.auth
  if (!before) return
  const kept = Object.fromEntries(snapshot.decisions.modules.kept.map(({ module, step }) => [module, step]))
  return { lastSteps: { ...kept, ...lastStepsOf(before) }, on: Object.keys(before.modules) as ModuleId[], stepRecord: before.modules.auth?.tables.auth_steps !== undefined }
}

// Whether the snapshot records the user table as a relation Protobase did not make, which no statement alters.
const externalUser = (snapshot: Snapshot | undefined, target: AuthTarget) => {
  const user = target.names.names.table('user')
  const userName = target.names.schema === undefined ? user.name : `${target.names.schema}.${user.name}`
  return snapshot?.decisions.external?.includes(userName) ?? false
}

// The default organization of a store whose organizations step 3 made none in, as the snapshot records none once they
// were on, once the config names one (`missingDefaultSql`): the snapshot records it then, so it is written once.
const namedDefault = (snapshot: Snapshot | undefined, target: AuthTarget) => {
  const decisions = snapshot?.decisions.organizations
  const madeIn = snapshotStore(snapshot)?.lastSteps.organizations ?? 0
  if (!decisions?.everOn || decisions.defaultOrganization !== null || !target.organizations || madeIn < 3) return []
  return [missingDefaultSql(target.names, target.organizations.default)]
}

/** The steps the store lacks after the snapshot's, which leave alone a user table the snapshot records as external. */
export const stepsAfter = (snapshot: Snapshot | undefined, target: AuthTarget) => offlineStepsMigration(target.names, snapshotStore(snapshot), target.organizations, externalUser(snapshot, target))

/** How to write what the steps cannot, once refused. */
export const customHint = 'Write the change by hand with `protobase migration --custom <name> --record-config`.'

/** The way through when a module turned off has no choice made for its tables. */
export const offHint = 'Run `protobase migration` in a terminal to choose what becomes of its tables, or pass `--off keep`, `--off archive` or `--off delete`'

/**
 * What becomes of the tables of the modules the config turns off: one choice for all of them, the run's own; or, by
 * module, the choice and the change that recorded it, as `migrate` takes them from the snapshot.
 */
export type OffChoices = OffChoice | Partial<Record<ModuleId, { choice: OffChoice; file: string }>>

// The choice for `module`, and the change it names; `undefined` when none was made.
const choiceOf = (off: OffChoices | undefined, module: ModuleId, file: string) => (typeof off === 'string' ? { choice: off, file } : off?.[module])

// Refuses to archive or delete a module again while its earlier archive is still there, whose names the new one would take.
const refuseArchivedAgain = (snapshot: Snapshot | undefined, off: readonly KeptModule[], choices: OffChoices | undefined) => {
  const again = off.filter(({ module }) => choiceOf(choices, module, '')?.choice !== 'keep' && snapshot?.decisions.modules.archived.some((archived) => archived.module === module))
  if (again.length === 0) return
  throw new Error(`${again.map(({ module }) => module).join(', ')} has an archive from an earlier time it was off: delete it first with \`protobase migration delete <module>\`, or pass \`--off keep\``)
}

// The archived modules the config turns on again, which are neither on nor kept in the snapshot: each starts again from
// its first step under the live names, while its archive stays as it is.
const freshAfterArchive = (snapshot: Snapshot | undefined, before: StoreModel | undefined, target: AuthTarget) =>
  (snapshot?.decisions.modules.archived ?? []).filter(
    ({ module }) => target.names.names.modules.includes(module) && !before?.modules[module] && !snapshot!.decisions.modules.kept.some((kept) => kept.module === module),
  )

// The modules the config turns on that the snapshot neither has on nor keeps: for the first time, or again after an
// archive, deleted since or not, whose columns left in use get back the foreign key the archive took.
const turnedOn = (snapshot: Snapshot | undefined, before: StoreModel | undefined, target: AuthTarget) =>
  before ? target.names.names.modules.filter((module) => !before.modules[module] && !snapshot!.decisions.modules.kept.some((kept) => kept.module === module)) : []

// The statements that forget the steps of each, before the steps.
const forgetArchived = (fresh: ReturnType<typeof freshAfterArchive>, before: StoreModel | undefined) => {
  const steps = before && stepRecordOf(before)
  if (!steps) return []
  return fresh.map(({ module }) => `-- ${module} on again after its archive: it starts again from its first step, and the archive stays as it is until \`protobase migration delete ${module}\`.\n${forgetStepsSql(steps, module)}`)
}

/**
 * The difference between the snapshot's auth store and the config's, from the snapshot alone: `migration`, what keeps
 * each module turned off (`off`, the choice made for them), the check that refuses to turn a kept one on again while
 * its tables hold rows, and the steps after each module's last one, undefined when there is none of these; the
 * store's model once it is applied; and the modules kept then, those turned off with archive or delete awaiting the
 * sign-off that archives them, with the migration `file` that turns them off.
 */
export const authDifference = (snapshot: Snapshot | undefined, target: AuthTarget | undefined, off?: OffChoices, file = '') => {
  const refusals = authRefusals(snapshot, target)
  if (refusals.length > 0) throw new Error(`${refusals.join('; ')}. ${customHint}`)
  const unset = target ? organizationRefusals(snapshot, target) : []
  if (unset.length > 0) throw new Error(unset.join('; '))
  const changes = moduleChanges(snapshot, target)
  if (!target) return { model: undefined, migration: undefined, changes, kept: keptAfter(snapshot?.decisions.modules.kept ?? [], changes) }
  const unchosen = changes.off.filter(({ module }) => choiceOf(off, module, file) === undefined)
  if (unchosen.length > 0) throw new Error(`${unchosen.map(({ module }) => module).join(', ')} is off in the config while ${snapshotFile} has its tables. ${offHint}.`)
  refuseArchivedAgain(snapshot, changes.off, off)
  const before = snapshot?.model.auth
  const steps = stepsAfter(snapshot, target)
  const existing = Object.keys(before?.modules ?? {}) as ModuleId[]
  const external = externalUser(snapshot, target) || target.names.users.keyTable !== undefined
  // Archive and delete keep the tables as keep does, until the sign-off archives them.
  const deferred = changes.off.map((module) => {
    const { choice, file: recorded } = choiceOf(off, module.module, file)!
    return choice === 'keep' ? module : { ...module, off: { choice, file: recorded, columns: retiredNames(target.names, module.module, existing, external) } }
  })
  const kept = keptAfter(snapshot?.decisions.modules.kept ?? [], { ...changes, off: deferred })
  const fresh = freshAfterArchive(snapshot, before, target)
  const parts = [
    ...forgetArchived(fresh, before),
    ...changes.off.map(({ module }) => keepSql(target.names, module, existing, external)),
    ...changes.revived.flatMap(({ module, step }) => [revivalCheckSql(target.names, module, step), ...[unwatchSql(target.names, module, existing, external)].filter((text) => text !== undefined)]),
    ...(steps ? [steps.sql] : []),
    ...namedDefault(snapshot, target),
    ...turnedOn(snapshot, before, target).flatMap((module) => [restoredKeysSql(target.names, module, existing)].filter((text) => text !== undefined)),
  ]
  const model = storeModel(target.names, steps || !before ? latestSteps(target.names.names.modules) : snapshotStore(snapshot)!.lastSteps)
  // A store this version describes otherwise, such as a table whose rows now belong to an organization, is recorded anew.
  if (parts.length === 0 && redescribed(before, model)) parts.push(redescribedSql)
  const migration = parts.length === 0 ? undefined : { sql: parts.join('\n\n'), checks: steps?.checks ?? [], ...(steps?.after && { after: steps.after }) }
  return { migration, model, changes, kept }
}

/** Whether this version of Protobase describes the snapshot's store otherwise than the snapshot does, with no step to apply. */
export const redescribed = (before: StoreModel | undefined, model: StoreModel) => before !== undefined && !sameJson(before, model)

/** The migration that records the store as this version describes it, changing nothing in the database. */
export const redescribedSql = '-- The auth store as this version of Protobase describes it, such as which tables hold the rows of an organization; nothing in the database changes.'
