import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { authDifference } from '../migration/snapshot/auth-difference'
import { authOf, cleanProjects, migrate, migrationsOf, newProject, testOrganizations } from '../migration/snapshot/project-fixture'
import { snapshotFile, type Snapshot } from '../migration/snapshot/snapshot-file'
import { runDumpPhase } from './dump-phase'
import { refuseOrganizationsLoss } from './organizations-history'

afterEach(cleanProjects)

// A snapshot whose store had organizations on, as `protobase migration` records it.
const everOn = (): Snapshot => {
  const { model } = authDifference(undefined, authOf({}, true))
  const decisions = { modules: { kept: [], archived: [] }, organizations: { everOn: true, defaultOrganization: testOrganizations.default } }
  return { format: 1, protobaseVersion: '1.0.0', endsAt: { id: 'first' }, modelHash: 'hash', model: { auth: model! }, decisions, physical: {} }
}

it('refuses an import that would lose organizations on before while the config has them off, or no auth store', () => {
  expect(() => refuseOrganizationsLoss(everOn(), { ...authOf({}, false), organizations: testOrganizations })).toThrow('protobase.snapshot.json records organizations on before, which the import would lose')
  expect(() => refuseOrganizationsLoss(everOn(), undefined)).toThrow('protobase.snapshot.json records organizations on before, which the import would lose')
})

it('refuses a config without the default organization the snapshot needs, and passes one with organizations on', () => {
  expect(() => refuseOrganizationsLoss(everOn(), { ...authOf({}, true), organizations: undefined })).toThrow('organizations.default is not set')
  expect(() => refuseOrganizationsLoss(everOn(), authOf({}, true))).not.toThrow()
})

it("stops the import's first run before it writes anything, when the snapshot it removes had organizations on", async () => {
  const projectDir = await newProject()
  await migrate(projectDir, authOf({}, true))
  const config = "export default { url: 'http://localhost:1', auth: { organizations: { enabled: false, default: { id: 'main', name: 'Main', slug: 'main' } } } }\n"
  await writeFile(path.join(projectDir, 'protobase.config.ts'), config)
  const snapshot = await readFile(path.join(projectDir, snapshotFile), 'utf8')

  const options = { sourceUrl: 'postgres://localhost:1/source', targetUrl: 'postgres://localhost:1/target', projectDir, migrationsDir: migrationsOf(projectDir) }
  await expect(runDumpPhase(options, () => {})).rejects.toThrow(`${snapshotFile} records organizations on before`)
  expect(await readFile(path.join(projectDir, snapshotFile), 'utf8')).toBe(snapshot)
  expect(await readFile(path.join(projectDir, 'protobase.config.ts'), 'utf8')).toBe(config)
})
