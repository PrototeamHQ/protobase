import { Node } from 'ts-morph'
import { exportedConfigObject, withEntries } from './config-object'

/**
 * `protobase.config.ts` declaring the jobs of `declarations` (each one entry of `jobs`, such as
 * `'purge': { schedule: '0 3 * * *' }`) named `names`: `existing` with them added to its `jobs`, or with a `jobs` of
 * them, or a new config when there is none. `undefined` when the file is not one it can change: it exports no object it
 * can see, its `jobs` is no object written out, or it declares one of these names already.
 */
export const configWithJobs = (existing: string | undefined, names: string[], declarations: string[]) => {
  if (existing === undefined) return `import { defineConfig } from '@protobase/config'\n\nexport default defineConfig({\n  jobs: {\n${declarations.map((entry) => `    ${entry},\n`).join('')}  },\n})\n`
  const { object } = exportedConfigObject(existing)
  if (!object) return undefined
  const jobs = object.getProperty('jobs')
  if (!jobs) return withEntries(existing, object, [`jobs: { ${declarations.join(', ')} }`])
  const declared = Node.isPropertyAssignment(jobs) ? jobs.getInitializer() : undefined
  if (!declared || !Node.isObjectLiteralExpression(declared)) return undefined
  if (names.some((name) => declared.getProperty(name) ?? declared.getProperty(`'${name}'`))) return undefined
  return withEntries(existing, declared, declarations)
}
