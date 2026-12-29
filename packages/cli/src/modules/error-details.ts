import { ModuleAdditionError, ModuleTargetError } from './add-errors'
import { ModuleRequirementsError } from './requirements'
import { ModuleOptionsError } from './selection'

/** Preserve the single-check formats. In a combined report each issue identifies its own check. */
export const moduleErrorDetails = (error: Error) => {
  if (error instanceof ModuleRequirementsError) return { code: 'module_requirements', issues: error.issues }
  if (error instanceof ModuleOptionsError) return { code: 'module_options', issues: error.issues }
  if (!(error instanceof ModuleAdditionError)) return {}
  const issues = error.errors.flatMap<object>((part) => {
    if (part instanceof ModuleRequirementsError) return part.issues
    if (part instanceof ModuleOptionsError) return part.issues.map((issue) => ({ kind: 'option', ...issue }))
    if (part instanceof ModuleTargetError) return [{ kind: 'target', module: part.module, message: part.message }]
    return []
  })
  return { code: 'module_addition', issues }
}
