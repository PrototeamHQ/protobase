import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanProjects, newProject } from './project-fixture'
import { readSnapshot, snapshotFile, snapshotFormat } from './snapshot-file'

afterEach(cleanProjects)

describe('reading protobase.snapshot.json', () => {
  it('is nothing in a project without one', async () => {
    expect(await readSnapshot(await newProject())).toBeUndefined()
  })

  it('refuses pre-release app module records without settings', async () => {
    const dir = await newProject()
    await writeFile(path.join(dir, snapshotFile), JSON.stringify({
      format: snapshotFormat,
      decisions: { modules: { kept: [], archived: [] }, appModules: { 'fixture-modules/notes': { version: '1.0.0' } } },
    }))
    await expect(readSnapshot(dir)).rejects.toThrow('records module fixture-modules/notes in an obsolete pre-release format without module settings')
  })

  it('says how to resolve a merge conflict in it', async () => {
    const dir = await newProject()
    await writeFile(path.join(dir, 'protobase.snapshot.json'), '{\n<<<<<<< HEAD\n  "format": 1\n=======\n  "format": 1\n>>>>>>> other\n}\n')
    await expect(readSnapshot(dir)).rejects.toThrow(
      "protobase.snapshot.json has a merge conflict: take the other branch's protobase.snapshot.json, delete this branch's migrations that record the framework's schema, copying the statements of a custom one out first, and run `protobase migration` again with the config as it was before a custom one renamed what it renames; then put its statements in a new one that `protobase migration --custom <name> --record-config` writes with the config as it is now",
    )
  })
})
