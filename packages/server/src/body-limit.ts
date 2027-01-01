import { bodyLimit } from 'hono/body-limit'
import { HttpProblem } from './problem'

/** The largest body, in bytes, a route takes from a caller it does not know yet, unless the route needs less. */
export const maxUnauthenticatedBodyBytes = 1024 * 1024

/** Refuses a body over `maxSize` bytes with a 413, before anything parses it, whether or not it declares its length. */
export const limitBody = (maxSize: number) =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new HttpProblem(413, 'too-large', 'Payload Too Large', `The body is larger than ${maxSize} bytes`)
    },
  })
