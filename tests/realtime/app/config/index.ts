import { f, resource } from '@protobase/schema'

export const conversations = resource('conversations').table('conversations').fields({ id: f.integer().readOnly(), title: f.text() }).primaryKey((r) => r.id).live()
export const conversation_members = resource('conversation_members')
  .table('conversation_members')
  .fields({ id: f.integer().readOnly(), conversation_id: f.relation('conversations').filterable(), user_id: f.text().filterable() })
  .primaryKey((r) => r.id)
  .live()
export const messages = resource('messages').table('messages').fields({ id: f.integer().readOnly(), conversation_id: f.relation('conversations').filterable(), body: f.text() }).primaryKey((r) => r.id).live()

export const rooms = resource('rooms').table('rooms').fields({
  id: f.integer().readOnly(),
  member_ids: f.json().optional(),
}).primaryKey((r) => r.id).live()
export const posts = resource('posts').table('posts').fields({
  id: f.integer().readOnly(),
  room_id: f.relation('rooms').filterable(),
  body: f.text(),
}).primaryKey((r) => r.id).live()

export const presences = resource('presences').table('presences').fields({
  user_id: f.text().filterable(),
  status: f.text(),
  since: f.timestamp(),
}).primaryKey((r) => r.user_id).live()
