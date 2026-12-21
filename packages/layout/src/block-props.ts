import type { AppAddress, FieldFormat, PageWidth, RowButtonModel, ToolCallFields } from '@protobase/schema'
import type { TextLine, TextLines } from './text-lines'
import type { LayoutChildren, LayoutNode, LayoutValue } from './node'
import type { TableColumn } from './table-columns'
import type { ActionDisable } from './action-disable'

// The props each built-in block is stored with, as /meta serves them and the UI draws them; what a block takes as it is
// written, with typed names and arrows, is in typed/inputs.ts.
/** One element or several, for slots such as a card's header `actions`. */
export type Elements = LayoutNode | LayoutNode[]

/** How many grid columns an element spans when it sits in a `Grid`. */
export type GridSpan = 1 | 2 | 3 | 4

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost'

/**
 * Tailwind classes for the element's outer element, such as `rounded-xl bg-primary/10 p-6`, which the web draws as
 * Tailwind does the classes in the app's components. Every built-in element takes them; a client that cannot use them
 * draws the element without them.
 */
export type Styled = { className?: string }

/** Records of `resource` matching `filter` (AIP-160, like the API's `filter`) in `sort` order (AIP-132, like `order_by`). */
export type DataProps = { resource: string; filter?: string; sort?: string }

type Heading = { title?: string; description?: string; actions?: Elements }

export type PageProps = {
  title: string
  description?: string
  actions?: Elements
  /** `full` fills the content pane beside the sidebar instead of the centred column, the default. */
  width?: PageWidth
  /**
   * Query parameters of the page's address it reads without drawing them, such as `['app']` for `/add-user?app=7`: each
   * is `@params.<name>` in its conditions, slots, function reads' queries, form bodies and links.
   */
  params?: string[]
  /**
   * Switches the session, as the page opens, to the organization the address names in `param`, by its id or slug, such
   * as an app's Upgrade link with `?workspace=acme`, then reads afresh; one the person is no member of shows `notMember`
   * in place of the page. `param` is one of `params`.
   */
  organization?: { param: string; notMember: string }
  children?: LayoutChildren
}
export type GridProps = { columns?: 1 | 2 | 3 | 4; span?: GridSpan; children?: LayoutChildren }
export type CardProps = Heading & { span?: GridSpan; children?: LayoutChildren }
export type StatProps = {
  label: string
  /** A fixed value. */
  value?: string | number
  /** Counts the records of `resource` that match `filter`, and links to that list. */
  resource?: string
  filter?: string
  /** A field of the record around it, such as `plan.name`. */
  field?: string
  format?: FieldFormat
  description?: string
  span?: GridSpan
}
export type RecordCardProps = DataProps & Heading & { recordKey?: string; empty?: string; span?: GridSpan; children?: LayoutChildren }
/** A field of the record around it under its label; `source` is its path, as react-admin's fields name it. */
export type FieldProps = { source: string; label?: string | false; format?: FieldFormat; /** Shown when the value is empty, such as "No message"; without it, a record's empty field shows a dash and a function answer's empty value nothing. */ emptyText?: string }
/**
 * A table of `resource`'s records; without `resource`, inside a `RelatedList`, `LinkedRecords` or
 * `FieldItems`, of that list's records, which it reads nothing of its own for, as react-admin's `DataTable` does.
 */
export type TableProps = Omit<DataProps, 'resource'> &
  Heading & {
    resource?: string
    /**
     * Field names, or `{ name, priority }` with 1 the most important. At mobile width the table shows at most three
     * columns: those with a priority when it gives any, else the title, then badge columns such as enums, then the rest.
     */
    columns?: TableColumn[]
    /**
     * A last column with a button on each row to an address its fields name, such as
     * `{ label: '{{verb}}', to: { kind: 'record', resource: 'tasks', key: '{{task_id}}', tab: '{{tab}}' } }`, or to the outside
     * page a field holds, `{ label: 'Report', href: '{{report_url}}' }`; a row with no value for a field it names shows none.
     */
    button?: RowButtonModel
    /** Rows can be selected, and the view's `bulk` actions run on the selected rows, as on the list page. */
    bulk?: boolean
    /** How many records it shows, the first in `sort` order; default 10. "View all" opens the rest in the list. */
    limit?: number
    /** The display of the resource's list it opens in, such as `cards`; the list's default when omitted. */
    display?: string
    empty?: string
    span?: GridSpan
    /**
     * The page parameter a row's choice writes its key into, such as `task` for `?task=42`: each row links to the page
     * with it, and the children draw inside the chosen row's record, or nothing while none is chosen.
     */
    select?: string
    /**
     * Tree mode: the field holding the key of each row's parent row, such as `parent_id`. A row whose parent is none of
     * the rows shown is a root; the others sit indented under their parent, which can fold them away. Siblings keep the
     * table's order.
     */
    parent?: string
    /** The field of a row that another row's `parent` holds; the primary key by default, and needed when that has several fields. */
    parentKey?: string
    children?: LayoutChildren
  }
/** How a `CardRow` draws its records: `row`, small cards side by side, or `list`, one under another as a plain list. */
export type CardRowLayout = 'row' | 'list'
export type CardRowProps = DataProps &
  Heading & {
    layout?: CardRowLayout
    /**
     * With `layout="list"`, where rules part its lines: `false` parts them by space alone, for lines that read as one
     * group, and a condition over each line's record draws the rule above that line only while it holds, such as
     * `"kind != 'waiting'"` for no rule above a last line of what waits.
     */
    rules?: boolean | string
    limit?: number
    empty?: string
    span?: GridSpan
    children?: LayoutChildren
  }
/**
 * What a filter finds, as the resource's list draws it: the filter's chips, how many records match, and the records as
 * the cards of `display` in one row that scrolls sideways, loading more as it scrolls, with "View all".
 */
export type RecordRowProps = DataProps &
  Heading & {
    /** How many records it shows at most; every one that matches when omitted. */
    limit?: number
    /** The cards display of the resource's view whose cards it draws; its first when omitted. */
    display?: string
    /** How wide each card is, in pixels; the display's `minWidth` when omitted, else 256. */
    minWidth?: number
    /** The space between cards, in pixels; the display's `gap` when omitted, else 12. */
    gap?: number
    empty?: string
    span?: GridSpan
  }
/** How a `RecordCards` lays out its cards: stacked full width, or in one row that scrolls sideways, snapping each card to its left edge. */
export type CardsLayout = 'stack' | 'carousel'
/** How wide each card of a carousel is, as a share of the block's width. */
export type CardWidth = '1/4' | '1/3' | '1/2' | '2/3'
/**
 * What a filter finds as the cards a record page's related section draws with `presentation: 'cards'`, stacked full
 * width under a heading that is not a card: each card its record's title linking to its page, its `fields` under their
 * labels with a long value cut short behind Show more, and its `cardActions`' buttons; "View all" opens the rest.
 */
export type RecordCardsProps = DataProps &
  Heading & {
    /** Default `stack`; `carousel` puts the cards in one row that scrolls sideways. */
    layout?: CardsLayout
    /** How wide each card of a carousel is, as a share of the block's width, so the next one peeks in; default `2/3`. */
    cardWidth?: CardWidth
    /** In a carousel, the narrowest a card gets, in pixels, though never wider than the block; default 192 (12rem). */
    minWidth?: number
    /** The space between cards, in pixels; default 12. */
    gap?: number
    /** The fields each card shows, through relations too (`task_id.title`); the list's columns when omitted. */
    fields?: string[]
    /** Named actions of the resource's view, as buttons on each card. */
    cardActions?: string[]
    /** How many records it shows, the first in `sort` order (the list's when omitted); default 10. */
    limit?: number
    /** The display of the resource's list "View all" opens, such as `cards`; the list's default when omitted. */
    display?: string
    empty?: string
    span?: GridSpan
  }
/** How a chart draws its groups: bars, a line through a date field's buckets, or a donut of a field's values. */
export type ChartType = 'bar' | 'line' | 'donut'
/** How long each bucket of a chart over a date or timestamp field is. */
export type ChartBucket = 'hour' | 'day' | 'week' | 'month' | 'year'
/**
 * Records of `resource` matching `filter`, grouped and added up as a chart: how many have each value of `groupBy`, or
 * fall in each bucket of it when it is a date or timestamp field, or with `sum` or `average` that of a numeric field.
 */
export type ChartProps = Heading & {
  resource: string
  filter?: string
  /** A filterable field, such as an enum, a boolean or a relation; an index must serve it. */
  groupBy: string
  /** Default `bar`; `line` is for a date `groupBy`, `donut` for one of values. */
  type?: ChartType
  /** With a date `groupBy`: a filterable field of values that splits each bucket, as stacked bars or a line per value, its 8 largest values and the rest as Other; an index must serve it. */
  splitBy?: string
  /** A numeric field each group adds up, instead of counting its records. */
  sum?: string
  /** A numeric field each group averages, instead of counting its records. */
  average?: string
  /** A date `groupBy`'s bucket; default `day`. */
  granularity?: ChartBucket
  /** How far back a date `groupBy` reaches; default `30d`. */
  range?: '7d' | '30d' | '90d' | '1y' | 'all'
  /** How many values a chart of values shows, the largest; default 10. */
  limit?: number
  empty?: string
  span?: GridSpan
}
/**
 * Records of `resource` matching `filter` as a timeline: a lane per value of `lane`, a bar per value of `bar` in it, and
 * each record a segment of its bar from `start` to `end`, coloured by its `color` value.
 */
export type TimelineProps = Heading & {
  resource: string
  filter?: string
  /** The field whose values each get a lane, such as a project. */
  lane: string
  /** The field whose values each get a bar, its records the bar's segments, such as a task. */
  bar: string
  /** A date or timestamp field where a segment starts. */
  start: string
  /** A date or timestamp field where a segment ends; a record without one runs to now. */
  end: string
  /** An enum field that colours each segment by its view's `valueColors`, striped for its `waitingValues`. */
  color: string
  /**
   * How many records it reads at most, page after page, from 1 to 100,000; default 20,000. With more, it draws the
   * latest by `start` and says how many it shows.
   */
  limit?: number
  empty?: string
  span?: GridSpan
  /**
   * The page parameter a bar's choice writes its `bar` value into, such as `task` for `?task=42`: each bar links to the
   * page with it, and the children draw inside the chosen bar's first record, or nothing while none is chosen.
   */
  select?: string
  children?: LayoutChildren
}
/** How a graph is laid out: in layers along its edges, or by force, linked nodes near each other. */
export type GraphLayoutName = 'layered' | 'force'

/**
 * The records of `nodes` as boxes and the records of `edges` as arrows between them, from the node an edge's `source`
 * holds the key of to the one its `target` holds, each node in the region of its `group` and coloured by its `status`.
 */
export type GraphProps = {
  /** The resource whose records are the nodes, each by its key, which is one field. */
  nodes: string
  /** The resource whose records are the edges. */
  edges: string
  /** The field of an edge that holds the key of the node it starts at. */
  source: string
  /** The field of an edge that holds the key of the node it ends at. */
  target: string
  /** The field of a node that names it: its text where it has no `node`, its link's name, and its line in the text form. */
  label: string
  /** The field of a node whose value puts it in a region with the nodes that hold the same. */
  group?: string
  /** An enum field of a node that colours it, as its view's `valueColors` give each value. */
  status?: string
  /** What each node shows, drawn inside its record: `{{path}}`s, fields and conditions of it, but no data blocks. */
  node?: LayoutNode | LayoutNode[]
  /** Which of the nodes it shows, AIP-160. */
  filter?: string
  /** Which of the edges it shows, AIP-160; an edge to a node it does not show is left out. */
  edgeFilter?: string
  /** The field of an edge shown on its middle. */
  edgeLabel?: string
  /** An enum field of an edge that colours its line, as the edges view's `valueColors` give each value. */
  edgeStatus?: string
  /** A condition on an edge, AIP-160, under which its line moves, as for work that runs along it. */
  animated?: string
  /** A condition on an edge under which its line is dashed. */
  dashed?: string
  /** A condition on an edge under which its line is dotted, over `dashed`. */
  dotted?: string
  /** `layered` (the default), or `force`. */
  layout?: GraphLayoutName
  /** Which way a layered graph's edges run: `down` (the default), which keeps it narrow on a phone, or `right`. */
  direction?: 'down' | 'right'
  /** Two number fields of a node that place it, its top left corner: a node without them is laid out under the placed ones. */
  x?: string
  y?: string
  /**
   * The page parameter that holds the chosen node's key: each node links to the page with it chosen, and the children
   * draw inside the chosen node's record, beside the graph, or under it on a narrow screen.
   */
  select?: string
  /** What it shows without nodes. */
  empty?: string
  /** What draws in its place where it cannot draw, as when its records cannot be read, such as an `<Image function>` of the same graph. */
  fallback?: LayoutNode | LayoutNode[]
  children?: LayoutChildren
}

export type ProgressProps = {
  /** A number, or a field of the record around it. */
  value: number | string
  /** A number or a field; default 100. */
  max?: number | string
  label?: string
  /**
   * The bar's name to a screen reader in place of `label`, which then shows only as text over it, such as `Move progress`
   * while the label is the move's phase; with no label it names the bar alone.
   */
  barLabel?: string
  /** A condition on the scope, such as `state = 'failed'`: while it holds the bar is red, as a failed move's. */
  failed?: string
  /** `percent` writes how far it is as a share, `81%`, in place of `81 / 100`. */
  show?: 'percent'
  span?: GridSpan
}
export type ModalFormProps = {
  mode: 'create' | 'edit'
  /** The button that opens the form. */
  label: string
  fields: string[]
  /** Default: the resource of the record around it. */
  resource?: string
  recordKey?: string
  /** The dialog's title; default: the label. */
  title?: string
  /** Values sent with every create, such as the parent record's key. */
  values?: Record<string, LayoutValue>
  variant?: ButtonVariant
}
/**
 * A conversation: the latest `limit` records of a message resource, oldest first, each `text` under its `sender` and
 * `time`, scrolling to the newest as they arrive. `time` is the field that orders them.
 */
export type ThreadProps = Heading & {
  resource: string
  filter?: string
  /** Who wrote each message: a relation, named as the record it points at, or a text field. Without it, the messages are one author's and show under no name. */
  sender?: string
  /** When each message was sent: a date or timestamp field the API can sort by. */
  time: string
  /** The message itself. */
  text: string
  /** A short line under each message, such as whether it was delivered: a text or enum field, its enum labels shown. */
  status?: string
  /** A condition on the record around it, as `<Show when>` takes, such as `state = 'working'`: while it holds, the thread ends in a working indicator. */
  working?: string
  /** Tool calls drawn between the messages in time order, each with its status mark and its input, result and error on request. */
  calls?: ToolCallFields & { resource: string; filter?: string }
  /** How many of the latest messages it shows at first, and of the latest tool calls; default 50. Earlier ones load on request. */
  limit?: number
  empty?: string
  span?: GridSpan
}
/** A box that sends a message: each send creates a record of `resource` with the text in `field`, as the signed-in user. */
export type ComposerProps = {
  resource: string
  /** The text field the message goes in. */
  field: string
  /** Values sent with every message, such as the conversation's key. */
  values?: Record<string, LayoutValue>
  placeholder?: string
  span?: GridSpan
}
/**
 * A picture: a fixed one at `src`, or the PNG an API function draws, called with the reader's token as `GET /api/functions/<function>?width=&height=&theme=`:
 * the size in CSS pixels the client draws it at and its `light` or `dark` theme, for pictures such as a map that some
 * clients cannot draw themselves. A client that draws no images, such as one that shows text only, shows `alt`, or
 * nothing without it.
 */
export type ImageProps = (
  | {
      /** The API function, as in `functions/<function>.ts`; a reader who may not call it sees no image. */
      function: string
      src?: never
    }
  | {
      /** A fixed picture instead of a function's: an `https:` URL, or a path on the app's own origin such as `/logo.svg`. */
      src: string
      function?: never
    }
) & {
  /** What the picture shows, for screen readers and for clients that draw no images. */
  alt?: string
  /** How wide it is drawn; the width of the space it is in when omitted. */
  width?: number
  /** How tall it is drawn; when omitted, the function's picture decides, and the request names no height. */
  height?: number
  /** Every how many seconds the client asks for it again; once when omitted. Regaining window focus never asks again. */
  refresh?: number
}
export type ActionProps = {
  name: string
  resource?: string
  /** A logo before its label, such as another app's: an `https:` URL or a path on the app's own origin. */
  logo?: string
  /** `text` draws the logo in the text's colour, as a mask of its shape, so a one-colour mark follows dark mode. */
  logoTint?: 'text'
  /** Its text; as lines, the first whose `when` holds, such as `[{ when: '@action.restore.running', text: 'Restoring' }, { text: 'Restore' }]`. */
  label?: string | TextLine[]
  variant?: ButtonVariant
  /** In a list, whether its label counts the records it applies to, as "Approve (3)"; it does unless `false`. */
  count?: boolean
  /**
   * The title of the dialog it opens, its `{{…}}` filled from the record around it, such as the line a list of records
   * sits on; the action's label by default.
   */
  title?: string
  /**
   * Where this button shows its action disabled, whatever the view allows: each `when` that holds on the record it runs
   * on adds its `reason`, its `{{field}}` slots filled from that record. Pressed, it opens a dialog that says why, with
   * the button of each held condition's `offer`, another action of the view, such as one that asks again. In a list, a
   * record one holds on is not ready: the button runs on the ready ones, and shows disabled while none is.
   */
  disable?: ActionDisable[]
  /** In a list, whether it runs only once every record is ready, as all or none, instead of on the ready ones; disabled with why until then. */
  all?: boolean
  /** The line under its dialog's title, its `{{…}}` filled from the record around it, instead of the action's `confirm`; `false` shows none. */
  intro?: string | false
  /** Its dialog's wording of the action's inputs, by input name. */
  inputs?: Record<string, ActionInputWording>
  /**
   * A condition over its dialog's form while which its dialog's button is held, such as `NOT @form.valid` for Approve
   * until each box of a sign-off is ticked.
   */
  submitDisabled?: string
  /**
   * Its dialog's own button, the one that runs the action, such as "Done" where the button that opens it says "Mark
   * done"; its label by default. As lines, the first whose `when` holds, such as `[{ when: '@form.sending', text: 'Saving…' }, { text: 'Save' }]`.
   */
  submit?: TextLines
  /** `cancel` puts focus on its dialog's Cancel as it opens, rather than on the first input. */
  initialFocus?: 'cancel'
  /**
   * Where a failure of its button's run shows, until it runs again, in place of a toast: `below`, under the button, or
   * `before`, beside it on its left. A failure in its dialog stays the dialog's to show. Not in a list, whose toast counts
   * the records.
   */
  failure?: 'below' | 'before'
  /** Sends each failure of its button's run to the app's error tracking too, such as a call that should never fail. */
  report?: boolean
  /**
   * A line beside its button once its run succeeded, in place of the done toast, its `{{…}}` filled from the record
   * around it and from what its flow's named calls answered, `@data.<name>`, such as "Adding the sample data…" for work
   * that goes on after the call; until it is pressed again. As lines, the first whose `when` holds, such as one for a
   * call that answered `merged` and one for one that did not.
   */
  ran?: TextLines
  /**
   * `popover` asks its flow's dialogs in a small panel dropped from its button on a wide screen, over the page, instead
   * of a modal, such as a "Cancel plan?" with Cancel plan and Keep plan; a phone keeps its sheet. `inline` asks in its
   * place, as part of the page, in place of its button, such as "Unlink shop-api? The repository stays on GitHub.".
   */
  ask?: 'popover' | 'inline'
  /** The label of the button that closes what it asks and keeps things as they are, such as "Keep plan"; Cancel by default. */
  keep?: string
  /** `md` draws its button full size, such as a page's main action or a plan tile's; small by default. */
  size?: 'sm' | 'md'
  /** `false` only holds its button while it runs, greyed, with no spinner. */
  spinner?: boolean
  /** `true` keeps its button pressable while it runs, with no spinner, such as a Try again pressed again before its call answers. */
  pressable?: boolean
}
/** How an `Action` block's dialog words one of its action's inputs, over what the action declares; `label` `false` shows none, nor a lone required mark. */
export type ActionInputWording = {
  label?: string | false
  help?: string
  /** For a checklist, the note it shows when the records hold nothing to tick. */
  empty?: string
}
/**
 * Its children while `when` holds, else `fallback`, as SolidJS's `<Show when fallback>`; `when` is an AIP-160 condition
 * on the records around it, such as `status = 'done'`.
 */
export type ShowProps = { when: string; fallback?: string | Elements; children?: LayoutChildren }
/** The first of its `Match`es whose `when` holds, else `fallback`, as SolidJS's `<Switch fallback>`. */
export type SwitchProps = { fallback?: string | Elements; children?: LayoutChildren }
/** One branch of a `Switch`, drawn when it is the first whose `when` holds. */
export type MatchProps = { when: string; children?: LayoutChildren }
/**
 * A link: `to` an address in the app, `{{field}}` in it filled from the record around it, or an `href` that leaves the
 * app (`https:`, `mailto:`). One of the two.
 */
export type LinkProps = ({ to: AppAddress; href?: never } | { href: string; to?: never }) & {
  /** Draws it as a button of this variant, with the button's hover and focus states; `className` then adds to it. */
  variant?: ButtonVariant
  /** A tooltip shown on hover, `{{path}}` in it filled from the records around it. */
  title?: string
  /** A logo before what it shows, such as another app's in a menu: an `https:` URL or a path on the app's own origin. */
  logo?: string
  /** `text` draws the logo in the text's colour, as a mask of its shape, so a one-colour mark follows dark mode. */
  logoTint?: 'text'
  /** Shows the logo alone, as wide as it is, such as an app's wordmark, its children naming the link only for screen readers. */
  logoAlone?: boolean
  /** With `to`, loads the page in full, as a new visit does, instead of opening it in place, such as leaving a flow for good. */
  reload?: boolean
  /** With an `https:` or `http:` `href`, opens it in this tab, as the app's own pages open, instead of a new one. */
  sameTab?: boolean
  /**
   * Followed, it first posts to the API function `function`, with `body` filled where it draws, and goes where the
   * answer's `url` says, an `https:` URL or a path on the app's origin, such as an app's signed-in address once its
   * opening is recorded; to its own `to` or `href` when the call fails or answers none. It opens in this tab, and a
   * click that opens a new tab or copies the link only follows it.
   */
  via?: { function: string; body?: Record<string, LayoutValue> }
  children?: LayoutChildren
}

/** One route per `Tab` below the page's address: the first tab at the page's own, each other at `/<page>/<tab name>`. */
/**
 * A page's tabs, or a record page's in a block tree: there `param` names the query parameter of the record's address that
 * holds the shown tab's name, as `?view=history`, since the record's address is the record's own.
 */
export type TabsProps = { param?: string; children?: LayoutChildren }
/** One tab of a `Tabs`: `name` is its address, after the page's, `label` the word it shows. */
export type TabProps = { name: string; label: string; children?: LayoutChildren }

/**
 * The signed-in person's own record of `resource`, a resource whose `.owner(...)` is its key, as settings: each of
 * `fields` as a control that saves on change, its default until the first save creates the record. Every caller, an
 * admin too, reads and writes only their own record of it. `fields` defaults to every field a person can set.
 */
export type SettingsProps = { resource: string; fields?: string[]; title?: string; description?: string; span?: GridSpan }

/** Everyone who can sign in, for admins: inviting by email, adding accounts, changing roles and blocking. Takes no props but `className`. */
export type UsersProps = Styled

/**
 * A part of the signed-in person's own account, for the `account` page only: their profile, password, passkeys,
 * two-factor authentication, connected accounts, connected apps, or the deletion of the account. Each takes no props but `className`,
 * loads its own data, and hides itself where it does not apply, such as Connected apps without MCP, or Delete account
 * with `auth.accountDeletion: false`.
 */
export type AccountBlockProps = Styled

// A block whose props name a resource: its type follows the `resource` it is given, so its fields and sort autocomplete
