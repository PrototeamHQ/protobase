import { l, view } from '@protobase/schema'
import type { AboutResource } from '../about-records'
import type { formTemplatesIn } from './data'

export const formTemplatesViewIn = (about: readonly AboutResource[]) => view<ReturnType<typeof formTemplatesIn>>('form_templates')
  .title((r) => r.name)
  .names({ singular: 'Form', plural: 'Forms' })
  .icon('file-text')
  .recordWidth('full')
  .fields((r) => ({
    name: r.name.help('What it is called, such as Inspection.'),
    slug: r.slug.label('Address').help('The last part of its web address. Left empty on a new form, it is made from the name.').format('code'),
    thanks: r.thanks.label('Thanks').help('What someone reads once they have sent it.').multiline(),
    access: r.access.label('Who fills it in').help('With Anyone, a visitor without an account can fill it in.')
      .valueLabels({ signed_in: 'People who sign in', public: 'Anyone' }),
    about: r.about.label('About').help('The kind of record it is filled in on. Left empty, it is a form of its own.').valueLabels(Object.fromEntries(about.map(({ resource, label }) => [resource, label]))),
    archived: r.archived.help('Nobody can fill in an archived form. What was sent stays.'),
  }))
  .list((r) => ({ columns: [r.name, r.access, r.slug, r.archived], sort: [[r.name, 'asc']] }))
  .filters((r, w) => [w.toggle(r.archived)])
  .layout((r) => [
    l.section('Form', [r.name, r.slug, r.access, ...(about.length > 0 ? [r.about] : []), r.thanks, r.archived]),
    l.related('Questions', { resource: 'form_questions', field: 'template_id', lines: { details: ['choices', 'help', 'shown_if_id', 'shown_answers'] }, help: 'People see changes once you publish the form.' }),
    l.related('Guidance', { resource: 'form_guidance', field: 'template_id', columns: ['question_id', 'above', 'below', 'answers', 'message'], help: 'What the form says under a question for some answers, such as a reading above a limit. People see changes once you publish the form.' }),
    l.related('Filled in', { resource: 'form_submissions', field: 'template_id', columns: ['submitted_at', 'submitted_by', 'search_text'], sort: 'submitted_at desc' }),
    l.related('Published versions', { resource: 'form_versions', field: 'template_id', columns: ['number', 'published_at', 'published_by'], sort: 'number desc' }),
  ])
  .actions((a) => [
    a.create('publish', { label: 'Publish', icon: 'upload', when: 'archived = false', resource: 'form_versions', values: { template_id: '{{id}}' } }),
    a.link('open', { label: 'Open the form', icon: 'external-link', when: 'archived = false AND versions > 0', to: { kind: 'form', form: '{{slug}}' } }),
  ])
