import { defineFunction, sendNotification } from '@protobase/server'

export default defineFunction({ roles: ['customer'] }, async (_request, { db, session }) => {
  await sendNotification(db, { userIds: [String(session.user.id)], inbox: true }, { title: 'Your order is ready' })
  return new Response(null, { status: 204 })
})
