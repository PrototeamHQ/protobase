import { appendFile } from 'node:fs/promises'
import type { PushSender } from '@protobase/server'

// The app records the tokens its push job hands to its test sender.
export default [{
  kinds: ['fcm'],
  send: async (_, devices) => {
    await appendFile('test-push-deliveries', devices.map(({ token }) => token + '\n').join(''))
    return devices.map(({ id }) => ({ id, result: 'ok' }))
  },
}] satisfies PushSender[]
