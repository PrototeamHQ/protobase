import { isApiError } from '@protobase/client'
import { text } from '../pages/messages'

/** What the server said of a failed read, alone: its problem's detail, or the failure's own words. */
export const failureMessage = (error: unknown) => (isApiError(error) ? (error.errors[0]?.message ?? error.message) : error instanceof Error ? error.message : text('couldNotLoad'))
