import { isApiError } from '@protobase/client'

/**
 * How recent a strong sign-in the server asks for, when it refused something for want of one
 * (`strong-sign-in-required`, with its minutes), and `undefined` for any other outcome.
 */
export const strongSignInMinutes = (error: unknown) => (isApiError(error) && error.slug === 'strong-sign-in-required' ? (error.problem.minutes ?? 15) : undefined)
