// What an app commonly needs and the feature that does it, at the top of llms.txt, so an assistant finds the feature
// before it writes its own. Each feature is its name as an app's code writes it, with the page and heading that
// explain it; scripts/docs-agent-files.ts checks on the built site that they exist.
interface Need {
  need: string
  features: { name: string; page: string }[]
}

const data = 'reference/data-config'
const ui = 'reference/ui-config'

export const needs: Need[] = [
  { need: 'A whole feature ready-made, such as team chat, before building resources for it', features: [{ name: 'modules', page: 'modules' }] },
  { need: 'Totals, counts and averages of related records', features: [{ name: '.rollup()', page: `${data}#rollups-and-formulas` }] },
  { need: "Amounts computed from a record's own numbers", features: [{ name: '.formula()', page: `${data}#rollups-and-formulas` }] },
  { need: "A linked record's field, such as an order's customer name", features: [{ name: '.lookup()', page: `${data}#lookups` }] },
  {
    need: "Lines of a record, such as an invoice's, edited and ordered on its page",
    features: [{ name: 'l.related(…, { lines: true })', page: `${ui}#record-lines` }, { name: '.position(…, { within })', page: `${data}#resource` }],
  },
  { need: 'Related records on a record page', features: [{ name: 'l.related()', page: `${ui}#related-records` }] },
  { need: 'A button that adds a related record', features: [{ name: 'a.create()', page: `${ui}#actions-that-create-a-record` }] },
  { need: 'Buttons that change a record', features: [{ name: '.actions()', page: `${ui}#actions-and-views-per-role` }] },
  { need: "A record's PDF, such as an invoice", features: [{ name: '@protobase/documents', page: 'reference/documents#writing-a-document' }] },
  { need: 'Text search', features: [{ name: '.search()', page: `${data}#resource` }] },
  {
    need: 'Filters and a chart above a list',
    features: [{ name: '.filters()', page: `${ui}#filters-and-the-chart` }, { name: '.chart()', page: `${ui}#charts-graphs-records-per-day-or-week-or-per-value-above-a-list` }],
  },
  {
    need: 'A subset of a resource, such as "My calls", as a filtered list of it, never a resource of its own',
    features: [{ name: '.namedList()', page: `${ui}#a-subset-of-a-resource-is-a-filtered-view` }],
  },
  { need: 'A list as cards, a map, a board, a calendar or a timeline', features: [{ name: 'd.cards(), d.map(), d.board(), d.calendar(), d.timeline()', page: `${ui}#list-displays` }] },
  {
    need: 'Import from and export to Excel and CSV, on every list already',
    features: [{ name: '.import()', page: `${ui}#importing-records` }, { name: '.export()', page: `${ui}#exports` }],
  },
  { need: 'Countries and currencies', features: [{ name: 'f.country(), f.currency()', page: `${data}#field-types` }] },
  {
    need: 'Money amounts, and email, phone and web links',
    features: [{ name: '.currency()', page: `${ui}#value-tones-and-currencies` }, { name: '.format()', page: `${ui}#names-and-columns` }],
  },
  { need: 'Uploaded files and images', features: [{ name: 'f.file()', page: 'reference/files' }] },
  {
    need: 'Checking or filling in values before a save',
    features: [{ name: '.validate()', page: `${data}#resource` }, { name: '.prepare()', page: `${data}#preparing-a-record` }],
  },
  {
    need: "Who may read and change what, and each organization's records apart",
    features: [{ name: '.access()', page: 'reference/access#capabilities' }, { name: '.tenant()', page: `${data}#resource` }],
  },
  {
    need: 'Who changed what, comments, and pages that refresh by themselves',
    features: [{ name: '.history()', page: 'reference/history' }, { name: '.comments()', page: 'reference/comments' }, { name: '.live()', page: 'reference/live' }],
  },
  { need: 'Background and scheduled work', features: [{ name: 'enqueueJob()', page: 'reference/jobs#enqueueing' }, { name: 'schedule', page: 'reference/jobs#recurring-jobs' }] },
  { need: 'Sending mail', features: [{ name: 'defineTemplate()', page: 'reference/email#templates' }, { name: 'mail.send()', page: 'reference/email#sending' }] },
  { need: 'Telling users in the app and by push', features: [{ name: 'sendNotification()', page: 'reference/notifications#sending' }] },
  { need: 'Calling another system when a record changes', features: [{ name: '.events()', page: 'reference/events#declaring-events' }, { name: 'subscription()', page: 'reference/webhooks#subscription' }] },
  { need: 'A form for people without an account', features: [{ name: 'formTemplate()', page: 'reference/forms' }] },
  { need: 'Fields a model fills', features: [{ name: '.ai()', page: 'reference/ai#ai-fields' }] },
  { need: 'A dashboard or other page of your own', features: [{ name: 'page()', page: 'reference/layouts#setup' }] },
  { need: 'An endpoint of your own', features: [{ name: 'defineFunction()', page: 'guides/api-functions#a-first-function' }] },
]
