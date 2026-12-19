// Writes packages/layout/src/shell-classes.json, the classes of the shell's stylesheet, which the server checks every
// app tree's `className` against: run it after a change to @protobase/ui's classes, as its test says.
//
//   bun scripts/shell-classes/write.ts
import { writeFile } from 'node:fs/promises'
import { shellClasses, shellClassesFile } from './shell-classes'

await writeFile(shellClassesFile, `${JSON.stringify(await shellClasses(), null, 2)}\n`)
