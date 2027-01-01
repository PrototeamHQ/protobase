// What `getUserMedia` rejects with for a device the person or the browser keeps from the page, or that is not there
const blockedNames = new Set(['NotAllowedError', 'SecurityError'])
const missingNames = new Set(['NotFoundError', 'NotReadableError', 'OverconstrainedError'])

/** Why `getUserMedia` gave no device: `blocked`, or `none` to use. Any other error is thrown again. */
export const mediaRefusal = (error: unknown): 'blocked' | 'none' => {
  if (!(error instanceof DOMException)) throw error
  if (blockedNames.has(error.name)) return 'blocked'
  if (missingNames.has(error.name)) return 'none'
  throw error
}
