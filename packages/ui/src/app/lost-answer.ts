import { FailedCall, NetworkError } from '@protobase/client'

/** Whether a request of the client's got no answer, such as one sent offline: it may have reached the server or not. A bug's own `TypeError` is none. */
export const isLostAnswer = (error: unknown) => error instanceof FailedCall || error instanceof NetworkError
