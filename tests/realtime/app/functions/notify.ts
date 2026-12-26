import { defineFunction, sendNotification } from '@protobase/server'

export default defineFunction({ roles: ['customer'] }, async (_request, { db, live, session }) => {
  const user = String(session.user.id)
  await sendNotification(db, { userIds: [user], inbox: true }, { title: 'Your order is ready' })
  await live.refresh({ user })
  return new Response(null, { status: 204 })
})
