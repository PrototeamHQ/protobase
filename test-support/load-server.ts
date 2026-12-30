import { createAdmin } from '@protobase/server'

// `createAdmin` loads the server on its first call. A test file that first calls it inside a test imports this, so the
// server loads with the file, as its other imports do, and not in that test's time.
await createAdmin({ resources: [], db: {} as never, authenticate: () => { throw new Error('No requests to this app') } })
