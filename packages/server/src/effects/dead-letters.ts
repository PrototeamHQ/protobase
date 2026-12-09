import { f, l, resource, view, type AccessContext } from '@protobase/schema'
import { effectsSchema } from './effects-sql'

const admins = ({ user }: AccessContext) => user?.roles?.includes('admin') ?? false

/**
 * The dead letters of the effects, over the `effects.dead_letters` view: the changes that used up their attempts, kept
 * until someone retries or deletes them. The admin app lists them with their last error, and puts one back among the
 * pending changes or deletes it through the view's triggers. Admins only, whatever the project's roles say.
 */
export const deadLetters = resource('effect_dead_letters')
  .table(`${effectsSchema}.dead_letters`)
  .fields({
    id: f.bigint().readOnly().filterable(),
    effect: f.text().readOnly().filterable().sortable(),
    key: f.text().readOnly().filterable(),
    before: f.json().optional().readOnly(),
    after: f.json().optional().readOnly(),
    attempts: f.integer().readOnly(),
    error: f.text().optional().readOnly(),
    failed_at: f.timestamp().readOnly().filterable().sortable(),
    retry: f.boolean(),
  })
  .primaryKey((r) => r.id)
  .access({ list: admins, read: admins, update: admins, delete: admins, create: () => false })

export const deadLettersView = view<typeof deadLetters>('effect_dead_letters')
  .names({ singular: 'Dead letter', plural: 'Dead letters' })
  .icon('mail-x')
  .title((r) => r.effect)
  .help("Changes an effect could not bring in step with their record after every attempt. Retry one once its cause is fixed: it runs again, from what the effect last acted on to the record now.")
  .fields((r) => ({
    effect: r.effect.label('Effect'),
    key: r.key.label('Record'),
    error: r.error.label('Last error'),
    attempts: r.attempts.label('Attempts'),
    failed_at: r.failed_at.label('Failed'),
    before: r.before.label('Before'),
    after: r.after.label('After'),
  }))
  .list((r) => ({ columns: [r.effect, r.key, r.error, r.failed_at], sort: [[r.failed_at, 'desc']] }))
  // What failed and on what, never `retry`, which only the Retry action sets.
  .layout((r) => [l.section('Failure', [r.error]), l.section('Change', [r.effect, r.key, r.before, r.after]), l.sidebar([r.attempts, r.failed_at])])
  .actions((a) => [
    a.update('retry', { label: 'Retry', icon: 'rotate-ccw', set: { retry: true }, confirm: 'Run this change once more, from now?' }),
    a.remove('delete', { label: 'Delete', icon: 'trash-2', confirm: 'Delete this dead letter? Its change will not run again.' }),
  ])
