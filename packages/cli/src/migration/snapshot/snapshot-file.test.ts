import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanProjects, newProject } from './project-fixture'
import { readSnapshot } from './snapshot-file'

afterEach(cleanProjects)

describe('reading protobase.snapshot.json', () => {
  it('is nothing in a project without one', async () => {
    expect(await readSnapshot(await newProject())).toBeUndefined()
  })

  it('says how to resolve a merge conflict in it', async () => {
    const dir = await newProject()
    await writeFile(path.join(dir, 'protobase.snapshot.json'), '{\n<<<<<<< HEAD\n  "format": 1\n=======\n  "format": 1\n>>>>>>> other\n}\n')
    await expect(readSnapshot(dir)).rejects.toThrow(
      "protobase.snapshot.json has a merge conflict: take the protobase.snapshot.json of the branch that wrote a migration with `protobase migration --custom --record-config`, or the other branch's when neither did, and run `protobase migration` again; when both did, take the other branch's, copy the statements out of this branch's such migration and delete it, then put them in a new one that `protobase migration --custom <name> --record-config` writes",
    )
  })
})
