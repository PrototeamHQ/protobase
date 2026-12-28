import { defineConfig } from '@protobase/config'

// A relay without a url, so protobase dev starts Protobase Realtime itself. The auth store is the test template's, in
// the public schema.
export default defineConfig({
  auth: { schema: 'public', roles: ['admin', 'customer'], people: ['admin'] },
  status: {},
  notifications: {},
  realtime: { relay: { app: 'chat', channels: {
    conversations: { members: { resource: 'conversation_members', channel: 'conversation_id', user: 'user_id' } },
    rooms: { members: { field: 'member_ids', organization: 'when-null' } },
  }, presence: { resource: 'presences', user: 'user_id', status: 'status', at: 'since' } } },
})
