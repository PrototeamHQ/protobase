import { badgeTones, isBadgeTone, type BadgeTone } from './badge-tones'
import type { BadgeShape, BlockElementModel, FieldChangeRule, FieldFormat, FieldViewModel, HelpWhen, JsonValue, RelationChoicesModel, ShowWhen } from './model'

const hexColor = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

const currencyCode = /^[A-Z]{3}$/

/** How a view shows one field, as `.fields((r) => ...)` hands it out: each hint returns a new field view. */
export class FieldView<N extends string = string, V = unknown> {
  /** @internal */
  constructor(
    /** The field's name. */
    readonly name: N,
    /** The hints given so far. */
    readonly props: FieldViewModel = {},
  ) {}

  /** What the field is called, instead of its name in words. */
  label(label: string) {
    return this.with({ label })
  }

  /**
   * A line under the field on the record page and in forms; `when: 'editing'` shows it only while the record is edited,
   * not on its read view (the view's `.helpWhen(...)` when omitted).
   */
  help(help: string, o: { when?: HelpWhen } = {}) {
    return this.with({ help, ...(o.when !== undefined && { helpWhen: o.when }) })
  }

  /**
   * When the field shows on the record page: `editing` only on its form and the create form, `reading` only on its read
   * view and locked form; `always` when omitted. Its lists, cards and filters show it either way.
   */
  when(when: ShowWhen) {
    return this.with({ when })
  }

  /**
   * Leaves the field off the create form, for one that makes sense only once the record exists, such as a choice among
   * records added after it; the create leaves it empty or to its default, and the record page shows it as usual. The
   * server stops at startup on a field a create needs: not optional and with no default.
   */
  notOnCreate() {
    return this.with({ notOnCreate: true })
  }

  /**
   * Asks `question` before a person changes the value in a form or a list cell, such as a flag that is easy to set by
   * mistake: once as the value first moves away from the saved one, not on every key. Cancelling keeps the value. See
   * [Confirming a change](docs/website/src/content/docs/reference/ui-config.mdx#confirming-a-change).
   */
  confirm(question: string) {
    if (question.trim() === '') throw new Error(`Field "${this.name}": .confirm() needs the question to ask`)
    return this.with({ confirm: question })
  }

  /**
   * What a change of this choice field does, as an action of the record would, by the first rule whose `when` holds
   * for the new value: a dialog of `confirm` and the record's `fields` that writes them with the new value, Cancel
   * keeping the old one, then `then`'s calls and go step. A change no rule holds for is a plain one. See
   * [Changes that ask first](docs/website/src/content/docs/reference/ui-config.mdx#changes-that-ask-first).
   */
  onChange(rules: FieldChangeRule[]) {
    const problem = rules.flatMap((rule, index) => {
      const at = `rule ${index + 1}`
      if (typeof rule.label !== 'string' || rule.label.trim() === '') return [`${at} needs a label, the dialog's title`]
      if (rule.fields?.includes(this.name)) return [`${at} asks for the field itself, whose new value it writes`]
      if (rule.when?.includes('@root.') && rule.root === undefined) return [`${at} reads @root: name the record page's resource with root`]
      return (rule.then ?? []).flatMap((step) => ('dialog' in step || 'switchOrganization' in step ? [`${at}: then takes calls and a go step only`] : []))
    })[0]
    if (problem) throw new Error(`Field "${this.name}": .onChange() ${problem}`)
    return this.with({ onChange: structuredClone(rules) })
  }

  /**
   * How the value shows: `badge` for statuses, `code` in monospace, `percent` with a % sign, `signed` with its sign, green
   * above zero and red below, `bytes` a whole number of bytes in the largest binary unit it fills, such as `1.5 GiB`, with
   * the exact count on hover, and `decimal-bytes` in decimal units, such as `1.5 GB`; `duration` and `seconds` a number of
   * milliseconds, such as `2 min 5 s` or `125.0 s`; for a text field, `email`, `phone` and `url` as a mail, call or open link, edited with an
   * email, phone or address keyboard on a mobile screen. `text` gives a `url` link the text it shows instead of the
   * address, fixed or with `{{field}}` placeholders from the record: `.format('url', { text: '{{title}}' })`. `icon`
   * shows a boolean as the icon `icon` names while it is true, with `label` as its hover text and for screen readers,
   * and as nothing while it is false: `.format('icon', { icon: 'circle-help', label: 'Not shaped yet' })`.
   */
  format(format: FieldFormat, o: { text?: string; icon?: string; label?: string } = {}) {
    if (format === 'icon') return this.iconFormat(o)
    if (o.icon !== undefined || o.label !== undefined) throw new Error(`Field "${this.name}": only format('icon') takes an icon and a label`)
    // Another format drops what an earlier one gave that only it shows: a url's link text, an icon's label
    const { linkText, iconLabel: _, ...props } = this.props
    if (o.text === undefined) return new FieldView<N, V>(this.name, { ...props, ...(format === 'url' && linkText !== undefined && { linkText }), format })
    if (format !== 'url') throw new Error(`Field "${this.name}": only format('url') takes a link text`)
    if (o.text.trim() === '') throw new Error(`Field "${this.name}": format('url') needs a link text that is not empty`)
    return new FieldView<N, V>(this.name, { ...props, format, linkText: o.text })
  }

  // A boolean's icon needs the icon and the words it stands for, which its hover and a screen reader give
  private iconFormat(o: { text?: string; icon?: string; label?: string }) {
    if (o.text !== undefined) throw new Error(`Field "${this.name}": only format('url') takes a link text`)
    if (o.icon === undefined || o.icon.trim() === '') throw new Error(`Field "${this.name}": format('icon') needs the icon to show, such as { icon: 'circle-help' }`)
    if (o.label === undefined || o.label.trim() === '') throw new Error(`Field "${this.name}": format('icon') needs a label that says what the icon means`)
    const { linkText: _, ...props } = this.props
    return new FieldView<N, V>(this.name, { ...props, format: 'icon', icon: o.icon, iconLabel: o.label })
  }

  /**
   * A text of several lines, such as a description: forms edit it in a box that grows with the text, and the record
   * page and cards keep its line breaks. Only a text field takes it.
   */
  multiline() {
    return this.with({ multiline: true })
  }

  /**
   * Markdown, such as notes: forms edit its source with a Write and Preview switch, and the record page, a page's field
   * blocks and a card's subtitle show it rendered, raw HTML shown as text and links opening in a new tab; the list's
   * table shows its text on one line. Only a text field takes it.
   */
  markdown() {
    return this.with({ markdown: true })
  }

  /**
   * HTML, such as a mail template or text pasted from a mail program: forms edit its source with a Write and Preview
   * switch, and the record page, a page's field blocks and a conversation's messages show it sanitised, keeping only
   * formatting, links, lists, tables and images; tables, the sidebar and cards show its text without tags. A value
   * without a tag is plain text and shows with its line breaks. Only a text field takes it. See
   * [HTML fields](docs/website/src/content/docs/reference/ui-config.mdx#html-fields).
   */
  html() {
    return this.with({ html: true })
  }

  /**
   * Adds a button to the field in forms that opens the camera and fills it from a barcode or QR code: a text with the
   * code, on a line of its own in a `.multiline()` text, and a relation with the record whose field `by` holds the code,
   * such as `r.product_id.scan({ by: 'sku' })`. Typing works as before. See
   * [Scanning a code](docs/website/src/content/docs/reference/ui-config.mdx#scanning-a-code).
   */
  scan(o: { by?: string } = {}) {
    if (o.by !== undefined && o.by.trim() === '') throw new Error(`Field "${this.name}": scan() needs by to name a field`)
    return this.with({ scan: { ...(o.by !== undefined && { by: o.by }) } })
  }

  /** Text before a number wherever it is shown, such as a currency sign: `.prefix('€')`. */
  prefix(prefix: string) {
    return this.with({ prefix })
  }

  /** The ISO 4217 code of the currency a decimal is an amount of, such as `.currency('EUR')`. Shown amounts use the currency’s sign and decimals. */
  currency(currency: string) {
    if (!currencyCode.test(currency)) throw new Error(`Field "${this.name}": currency "${currency}" is not an ISO 4217 code such as EUR`)
    return this.with({ currency })
  }

  /** Text after a number wherever it is shown, such as a unit: `.suffix(' m²')`. */
  suffix(suffix: string) {
    return this.with({ suffix })
  }

  /** How many decimals a number shows wherever it is shown. */
  decimals(decimals: number) {
    return this.with({ decimals })
  }

  /** Labels for an enum's values, such as `{ co_signer: 'Co-signer' }`; values left out read as themselves in words. */
  valueLabels(labels: { readonly [P in Extract<V, string>]?: string }) {
    return this.with({ valueLabels: { ...this.props.valueLabels, ...(labels as Record<string, string>) } })
  }

  /**
   * A line under each enum value where a form offers it, saying what it means, such as `{ desktop: 'UEFI with Secure
   * Boot and a TPM 2.0' }`: the form then offers the values as a list of cards, each with its line under its label.
   */
  valueDescriptions(descriptions: { readonly [P in Extract<V, string>]?: string }) {
    return this.with({ valueDescriptions: { ...this.props.valueDescriptions, ...(descriptions as Record<string, string>) } })
  }

  /**
   * A badge tone (`neutral`, `blue`, `green`, `amber`, `red` or `violet`) or a hex colour that fills the badge, per enum
   * value, such as `{ paid: 'green', a: '#00a651' }`; values left out are `neutral`.
   */
  valueColors(colors: { readonly [P in Extract<V, string>]?: BadgeTone | (string & {}) }) {
    const entries = Object.entries(colors as Record<string, string>)
    const wrong = entries.find(([, color]) => !isBadgeTone(color) && !hexColor.test(color))
    if (wrong) throw new Error(`Field "${this.name}": value colour "${wrong[1]}" of "${wrong[0]}" is not a tone (${badgeTones.join(', ')}) or a hex colour such as #00a651`)
    return this.with({ valueColors: { ...this.props.valueColors, ...Object.fromEntries(entries) } })
  }

  /** Enum values that mark a wait rather than work, such as `.waitingValues(['queued', 'blocked'])`: a `Timeline` draws them striped. */
  waitingValues(values: readonly Extract<V, string>[]) {
    return this.with({ waitingValues: [...values] })
  }

  /** `arrow` draws the field's badges as arrows pointing right, as on a rating scale such as the EU energy label. */
  badgeShape(badgeShape: BadgeShape) {
    return this.with({ badgeShape })
  }

  /**
   * An icon before the value on a card's meta row and above it in a section of key facts, by the names actions take,
   * such as `ruler`.
   */
  icon(icon: string) {
    return this.with({ icon })
  }

  /**
   * Narrows the records a relation's picker offers in forms to those `filter` matches, an AIP-160 filter over the resource
   * the relation points at, in `orderBy`'s order. Its `{{@form.<field>}}` slots read the values the form holds, so a
   * choice can follow another: `r.network_id.choices({ filter: 'host_id = {{@form.host_id}}', orderBy: 'is_default desc' })`
   * offers the networks of the host the form names, and none until it names one. It narrows what the picker offers;
   * the API still takes any record the writer may see. `detail` names fields of those records that show in a line under
   * each one's name, such as `detail: ['kind', 'bridge']`. See
   * [Relation choices](docs/website/src/content/docs/reference/ui-config.mdx#relation-choices).
   */
  choices(choices: RelationChoicesModel) {
    if (choices.filter !== undefined && choices.filter.trim() === '') throw new Error(`Field "${this.name}": choices() needs a filter that is not empty`)
    if (choices.orderBy !== undefined && choices.orderBy.trim() === '') throw new Error(`Field "${this.name}": choices() needs an orderBy that is not empty`)
    if (choices.detail !== undefined && (choices.detail.length === 0 || choices.detail.some((name) => name.trim() === ''))) throw new Error(`Field "${this.name}": choices() needs detail to name at least one field, each by name`)
    if (choices.none !== undefined && choices.none.label.trim() === '') throw new Error(`Field "${this.name}": choices() needs none to have a label`)
    return this.with({
      choices: {
        ...(choices.filter !== undefined && { filter: choices.filter }),
        ...(choices.orderBy !== undefined && { orderBy: choices.orderBy }),
        ...(choices.detail !== undefined && { detail: [...choices.detail] }),
        ...(choices.none !== undefined && { none: { label: choices.none.label, ...(choices.none.detail !== undefined && { detail: choices.none.detail }) } }),
      },
    })
  }

  /**
   * Shows and edits the field with a field type Protobase brings, given `props` as plain data: `json`, any JSON value
   * edited as JSON text, `members`, which picks an organization's members into a JSON array of user ids, or a workflow
   * type, such as `r.members.widget('members')`. The server stops at startup on any other name. On a storage type the
   * field type does not show, the field shows as it would without it.
   */
  widget(name: string, props?: Record<string, JsonValue>) {
    return this.with({ widget: { name, ...(props && { props }) } })
  }

  /**
   * Edits the field on forms with a frame element declared with `needs: 'form'`, which gets the field's value and sets
   * it over the frame protocol, or opens a file field's file in a frame declared with `needs: 'file'`, which gets the
   * file's content: `r.body.frame(<OutlineEditor />)`, for files of the media `types` only when it names them, others
   * opening in the viewer for their type. Elsewhere, such as on the read view and in tables, the field shows as it
   * would without it. See
   * [Frame elements](docs/website/src/content/docs/reference/frames.md#a-field-or-a-file).
   */
  frame(element: BlockElementModel, options: { types?: string[] } = {}) {
    const needs = typeof element?.frame === 'object' && element.frame !== null ? (element.frame as { needs?: unknown }).needs : undefined
    if (needs !== 'form' && needs !== 'file') throw new Error(`r.${this.name}.frame takes an element of a frame declared with needs: 'form' or 'file', such as <OutlineEditor />`)
    const { types } = options
    if (types !== undefined && (needs !== 'file' || types.length === 0 || !types.every((type) => /^[\w.+-]+\/[\w.+-]+$/.test(type)))) throw new Error(`r.${this.name}.frame types name the media types a file frame opens, such as ['application/pdf']`)
    return this.with({ frame: structuredClone(element), ...(types && { frameTypes: [...types] }) })
  }

  /**
   * Where a file field's viewer finds the siblings its file refers to by name, such as a report's images, nearest
   * first: the record's own other files, then those of the records that share its value of each relation field in
   * turn, `r.file.siblings(['go_id', 'task_id'])` reading a go's files before its task's. Without it, the files of the
   * records that share each of its relations a list filters by. See
   * [Sibling files](docs/website/src/content/docs/reference/files.mdx#sibling-files).
   */
  siblings(fields: string[]) {
    if (!Array.isArray(fields) || fields.length === 0 || fields.some((name) => typeof name !== 'string' || name.trim() === '') || new Set(fields).size !== fields.length) {
      throw new Error(`r.${this.name}.siblings names the relation fields whose records hold its siblings, each once, such as ['task_id']`)
    }
    return this.with({ siblings: [...fields] })
  }

  private with(patch: FieldViewModel) {
    return new FieldView<N, V>(this.name, { ...this.props, ...patch })
  }
}
