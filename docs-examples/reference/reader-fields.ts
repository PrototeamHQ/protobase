import { sql } from 'kysely'
import { f, resource, view, type ReaderCompute } from '@protobase/schema'

// Each task says whether it is the reader's favourite, worked out for a whole page of tasks with one query, and the
// sidebar draws the reader's favourites bold.

// One value per task, in their order; the database answers only the reader's favourites among the page's tasks.
const isFavorite: ReaderCompute<boolean> = async (tasks, { caller, db }) => {
  const ids = tasks.map((task) => task.id as number)
  const { rows } = await sql<{ task_id: number }>`select task_id from favorites where user_id = ${caller.id} and task_id in (${sql.join(ids)})`.execute(db)
  const favorites = new Set(rows.map((row) => row.task_id))
  return ids.map((id) => favorites.has(id))
}

/** tasks: one row per task; favorites (user_id, task_id): one row per task a person marked. */
export const tasks = resource('tasks')
  .table('tasks')
  .fields({
    id: f.integer().readOnly().filterable().sortable().dbDefault(),
    title: f.text().sortable(),
  })
  .primaryKey((r) => r.id)
  .reader('is_favorite', { field: f.boolean(), reads: (r) => [r.id], compute: isFavorite })

export const tasksView = view<typeof tasks>('tasks')
  .title((r) => r.title)
  .nav({ recent: { orderBy: 'title asc', limit: 10, marks: { strong: 'is_favorite' } } })
