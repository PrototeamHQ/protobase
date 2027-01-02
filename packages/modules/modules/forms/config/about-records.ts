import { extendResource, l } from '@protobase/schema'

/** A resource whose records forms are filled in about. */
export type AboutResource = { resource: string; label: string; key: string }

/** Whether a form about `resource`, or about none, is filled in: the app may no longer name a resource it once did. */
export const isAboutNow = (about: readonly AboutResource[], resource: string | null) => resource === null || about.some((each) => each.resource === resource)

/** The forms filled in about a record on its page, and the button that lists those to fill in. */
export const formsAbout = ({ resource, key }: AboutResource) => extendResource(resource, {
  actions: (a) => [a.link('fill_in_form', { label: 'Fill in a form', icon: 'file-text', to: { kind: 'form', about: { resource, key: `{{${key}}}` } } })],
  layout: () => [l.related('Forms', {
    resource: 'form_submissions', field: 'id', through: { resource: 'form_links', field: 'record_key', resourceField: 'resource', key: 'submission_id', filter: `resource = "${resource}"` },
    columns: ['title', 'submitted_at', 'submitted_by'], sort: 'submitted_at desc',
  })],
})
