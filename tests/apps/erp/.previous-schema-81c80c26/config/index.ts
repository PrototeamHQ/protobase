import { f, resource } from '@protobase/schema'
const anyone = () => true
export const notes = resource('notes')
  .table('notes')
  .fields({ id: f.integer().readOnly(), body: f.text() })
  .primaryKey((r) => r.id)
  .access({ list: anyone, read: anyone, create: anyone, update: anyone, delete: anyone })
  .events((e) => e.crud())
  .history()
  .comments()
