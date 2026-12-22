import { flowBody } from '@protobase/schema/internal'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * What a form's call sends: its `body` as written, a template filled by `lookup`, or without one the answers as they
 * were given, so what the person typed, such as `Hello {{first_name}}`, is never filled from the page.
 */
export const sentBody = (body: unknown, answers: Record<string, unknown>, lookup: (path: string) => unknown): Record<string, unknown> =>
  isObject(body) ? flowBody(body, lookup) : { ...answers }
