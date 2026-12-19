import { bodyPaths } from './flow-steps'
import { parseTemplatePath } from './template-path'
import type { ActionInputModel } from './model'

// The values a create action writes into the record it makes: literals, `{{field}}` of the record it runs on, and
// `{{@form.<input>}}`, the answer to one of its inputs. The server fills them, as the caller, from the record it reads.

/**
 * Why a create's `values` cannot be used: a slot is a field of the record, `{{name}}`, or an input's answer,
 * `{{@form.<input>}}`, of an input the action asks for and never a secret, which the create would store.
 */
export const createValueErrors = (values: Record<string, unknown>, inputs: readonly ActionInputModel[] = []) =>
  bodyPaths(values).flatMap((path) => {
    const parsed = parseTemplatePath(path)
    if (parsed?.kind === 'context' && !parsed.explicit && parsed.names.length > 0) return []
    if (parsed?.kind !== 'data' || parsed.variable !== 'form' || parsed.names.length !== 1) return [`"{{${path}}}" is neither a field of the record nor @form.<input>`]
    const input = inputs.find((candidate) => candidate.name === parsed.names[0])
    if (!input) return [`"{{${path}}}" names input "${parsed.names[0]}", which it does not ask for`]
    return input.kind === 'secret' ? [`"{{${path}}}" names secret input "${input.name}", which a create never writes; ask for it in a flow's dialog, whose button's calls take it`] : []
  })

/** The fields of the record a create's `values` read, each once. */
export const createValueFields = (values: Record<string, unknown>) => [
  ...new Set(
    bodyPaths(values).flatMap((path) => {
      const parsed = parseTemplatePath(path)
      return parsed?.kind === 'context' ? parsed.names.slice(0, 1) : []
    }),
  ),
]
