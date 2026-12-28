import { defineRoles } from '@protobase/schema'

export default defineRoles({ admin: ['*'], customer: ['presences.read'] })
