import { linkHrefError, parseTemplatePath, tabAddressProblem, templatePlaceholders } from '@protobase/schema/internal'
import { blockSpecs, propProblems } from './block-specs'
import { cardBlockFields, cardBlockTypes } from './card-blocks'
import { listPageBlockTypes } from './list-page-blocks'
import { recordPageBlockTypes } from './record-page-blocks'
import { parseCondition } from './condition'
import { sampleSlots } from './filter-slots'
import type { LayoutChild, LayoutNode } from './node'
import { listProblems } from './check-lists'
import { pageParamProblems } from './check-page-params'
import { recordTabsProblems, tabsProblems } from './check-tabs'
import { detailsProblems } from './check-details'
import { overlayProblems } from './image-overlay'
import { bannerProblems, copyButtonProblems, menuProblems } from './check-content-blocks'
import { revealShapeProblems } from './check-reveal'
import { inlineFieldProblems } from './check-inline-fields'
import { createPageOnlyTypes } from './create-page'
import { stepsProblems } from './check-steps'
import { dialogOnlyTypes, patternProblem } from './form-inputs'
import { formInputTypes } from './form-input-types'
import { browserStateProblems, isFormState, stateNameProblems } from './state-paths'
import { focusParts } from './focus'
import { inlineFieldTypes, isInlineChild } from './inline-fields'
import { selectOf } from './select-blocks'
import { innermost, label, pageScope, walkTree, type Scope } from './walk'

/**
 * Problems that need a record around the element, which a `RecordCard`, a `CardRow` card or a `RecordRepeater` row
 * provides, or the record page's own record around its tree.
 */
const recordProblems = (node: LayoutNode, scope: Scope, pageActions: ReadonlySet<string>): string[] => {
  if (innermost(scope) || scope.root !== undefined) return []
  const { props } = node
  const outside = 'needs a record: put it inside a RecordCard, a CardRow or a RecordRepeater'
  if (inlineFieldTypes.has(node.type) || cardBlockFields(node).length > 0) return [outside]
  switch (node.type) {
    case 'Field':
    case 'Diff':
    case 'Call':
    case 'CodeBlock':
    case 'Reveal':
      return [outside]
    case 'CopyButton':
      return props.source !== undefined ? [`with "source" ${outside}`] : []
    case 'Stat':
      return props.field !== undefined ? [`with "field" ${outside}`] : []
    case 'Progress':
      return typeof props.value === 'string' || typeof props.max === 'string' ? [`with a field name ${outside}`] : []
    case 'ModalForm':
      return props.mode === 'edit' && (props.resource === undefined || props.recordKey === undefined) ? [`in edit mode ${outside}, or name "resource" and "recordKey"`] : []
    case 'Action':
      // An action of the page itself runs on no record, or on the item around it
      if (props.resource === undefined && pageActions.has(String(props.name))) return []
      return props.resource === undefined && scope.list?.resource === undefined ? [`${outside}, or in a RelatedList or LinkedRecords to run on its records, or name "resource", or declare it with page(..., { actions })`] : []
    case 'InPlaceForm':
      return props.resource === undefined ? [`${outside}, or name "resource"`] : []
    default:
      return []
  }
}

const statProblems = ({ props }: LayoutNode): string[] => {
  const sources = (['value', 'resource', 'field'] as const).filter((name) => props[name] !== undefined)
  if (sources.length !== 1) return ['takes exactly one of "value", "resource" (a count) and "field"']
  return props.filter !== undefined && props.resource === undefined ? ['"filter" needs "resource"'] : []
}

const chartStructureProblems = ({ props }: LayoutNode): string[] => (props.sum !== undefined && props.average !== undefined ? ['takes "sum" or "average", not both'] : [])

// A `LinkedRecord` links to its record unless `link` is false, as react-admin's does.
const isLink = (node: LayoutNode) => !node.custom && (node.type === 'Link' || node.type === 'UrlField' || (node.type === 'LinkedRecord' && node.props.link !== false))

// A link inside a link is no valid HTML: browsers split them apart.
const nestedLinkProblems = ({ children }: LayoutNode): string[] => {
  const problems: string[] = []
  for (const child of children) {
    if (typeof child === 'string') continue
    walkTree(child, (inner, { path }) => {
      if (isLink(inner)) problems.push(`holds another link at ${path}; a link cannot contain a link`)
    }, { path: label(child), scope: pageScope })
  }
  return problems
}

// A link goes `to` an address in the app, or to an `href` that leaves it or loads a path the server serves outside it.
export const linkProblems = (node: LayoutNode): string[] => {
  const { props } = node
  if ((props.to === undefined) === (props.href === undefined)) return ['takes exactly one of "to" (an address in the app) and "href" (a link that leaves it)']
  const error = typeof props.href === 'string' ? linkHrefError(props.href) : undefined
  return [...(error ? [error] : []), ...nestedLinkProblems(node)]
}

// A fixed picture is an `https:` URL or a path on the app's own origin
const pictureProblems = (prop: string, src: unknown): string[] => {
  if (typeof src !== 'string') return []
  const ownPath = src.startsWith('/') && !src.startsWith('//')
  return ownPath || src.startsWith('https://') ? [] : [`"${prop}" must be an https: URL or a path on the app's own origin, such as /logo.svg`]
}

// A picture comes from an API function or a fixed `src`.
const imageProblems = ({ props }: LayoutNode): string[] => {
  if ((props.function === undefined) === (props.src === undefined)) return ['takes exactly one of "function" (an API function draws it) and "src" (a fixed picture)']
  if (typeof props.src !== 'string') return []
  return [
    ...pictureProblems('src', props.src),
    ...(props.alt === undefined ? ['"alt" is required with "src": describe what it shows, or write alt="" when it only decorates'] : []),
    ...(props.refresh === undefined ? [] : ['"refresh" is for a function\'s picture; a fixed "src" does not change']),
  ]
}

// A `Text` is one line of text: what sits in it runs inline.
export const textProblems = ({ children }: LayoutNode): string[] =>
  children.every(isInlineChild) ? [] : ['holds text, <Link>s, <Text as="span">s and field components such as <TextField> only; put other elements beside it in a <Row> or <Column>']

const stringsIn = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(stringsIn)
  if (typeof value === 'object' && value !== null && !('children' in value && 'type' in value)) return Object.values(value).flatMap(stringsIn)
  return []
}

// Every `{{…}}` in a prop holds a Handlebars path and nothing else: no helpers, literals or triple braces.
const placeholderProblems = ({ props }: LayoutNode): string[] =>
  Object.entries(props).flatMap(([name, value]) =>
    stringsIn(value).flatMap((text) => [
      ...(text.includes('{{{') ? [`"${name}": {{{…}}} is not taken; write {{path}}`] : []),
      ...templatePlaceholders(text).filter((path) => !parseTemplatePath(path)).map((path) => `"${name}": "{{${path}}}" holds no path; write a field's name, ../name, this.name, @root.name, @params.name, @index, @first or @last`),
    ]),
  )

const isMatch = (child: LayoutChild) => typeof child !== 'string' && !child.custom && child.type === 'Match'

// A `Switch` holds `Match`es only, as SolidJS's does, and a `Match` sits in a `Switch` only.
const switchProblems = ({ type, children }: LayoutNode): string[] => {
  if (type === 'Switch') return children.every((child) => isMatch(child) || (typeof child === 'string' && child.trim() === '')) ? [] : ['holds <Match>es only']
  return children.some(isMatch) ? ['holds a <Match>, which only a <Switch> takes'] : []
}

// The shell draws its trees around every page, whose address is the page's: they hold no page parameters, chosen rows or
// block tabs, and no page of their own
const slotTreeProblems = (node: LayoutNode): string[] => {
  if (selectOf(node)) return [`<${node.type}> chooses a row into the page's address with "select", and a shell tree is around every page`]
  if (node.custom) return []
  if (node.type === 'Page') return ['<Page> is a composed page of its own; a shell tree is the blocks of a region around the pages']
  if (node.type === 'SelectInput' || node.type === 'Tabs') return [`<${node.type}> sets the page's address, and a shell tree is around every page`]
  return []
}

// A record page's address is the record's, which holds no page parameters, chosen rows or block tabs of its own
const recordTreeProblems = (node: LayoutNode): string[] => {
  if (selectOf(node)) return [`<${node.type}> chooses a row into the page's own address with "select", and a record page's address is the record's`]
  if (node.custom) return []
  if (node.type === 'Page') return ['<Page> is a composed page of its own; a record page\'s tree is the blocks inside one']
  if (node.type === 'SelectInput') return ['<SelectInput> sets the page\'s own address, and a record page\'s address is the record\'s; use l.tab for tabs']
  // Tabs keep their tab in a parameter of the record's address they name
  if (node.type === 'Tabs') {
    if (typeof node.props.param !== 'string') return ['<Tabs> on a record page names the parameter of the record\'s address its tab is in, such as param="view", or use l.tab for the page\'s own tabs']
    const problem = tabAddressProblem({ param: node.props.param })
    return problem ? [problem] : []
  }
  return []
}

// A focus tree's root is its `FocusPage`, the only one, and the parts that fill a focus page sit in one
const focusProblems = (node: LayoutNode, tree: LayoutNode, focus: boolean): string[] => {
  if (node.custom) return []
  if (node.type === 'FocusPage' && (!focus || node !== tree)) return ['<FocusPage> is only allowed as the root of a focus tree: .record({ focus: true, tree: <FocusPage>...</FocusPage> })']
  if (!focus && focusParts.has(node.type)) return [`<${node.type}> fills a focus page: put it in the tree of .record({ focus: true, tree: <FocusPage>...</FocusPage> })`]
  return []
}

/** The blocks only an email draws, around and in its text. */
export const mailOnlyBlocks = new Set(['Email', 'Button', 'Divider'])

/** The blocks an email draws: text, links, images and its own, shown by its data's values and conditions. */
const mailBlocks = new Set([...mailOnlyBlocks, 'Text', 'Trans', 'Link', 'Image', 'Box', 'Row', 'Column', 'Show', 'Switch', 'Match', 'FieldItems', 'RecordRepeater', 'Field', 'TextField', 'NumberField', 'DateField', 'BooleanField', 'UrlField', 'ChipField', 'Fragment'])

// An email's tree is drawn once, as the mail is sent, from its data alone: no reads, actions or page addresses
const mailProblems = (node: LayoutNode, mail: boolean): string[] => {
  if (node.custom) return mail ? [`<${node.type}> is no built-in block, such as a frame element, which an email cannot draw`] : []
  if (mail && !mailBlocks.has(node.type)) return [`<${node.type}> does not draw in an email, which takes ${[...mailBlocks].filter((name) => name !== 'Email' && name !== 'Fragment').join(', ')}`]
  if (!mail && mailOnlyBlocks.has(node.type)) return [`<${node.type}> draws only in an email: write it in defineTemplate's body`]
  if (mail && node.type === 'Link' && node.props.to !== undefined) return ['a link in an email takes "href", a full address, not "to"']
  return []
}

/**
 * The problems of one built-in block where `scope` is, without the models: its props and children against its spec, a
 * record around the blocks that show a record's fields, and its links, pictures, text, conditions and `{{path}}`s.
 * Wherever it sits in the tree, as another tree that takes built-in blocks, such as a document's, checks them; with
 * `links: false` for one that draws a `LinkedRecord` as no link, so one may sit in another.
 */
// An action in a list runs on its records, whose toast counts how it went on each, so it shows no failure of its own
const listFailureProblems = ({ props }: LayoutNode, scope: Scope): string[] => {
  const inList = scope.list?.resource !== undefined && (props.resource === undefined || props.resource === scope.list.resource)
  return inList && ['failure', 'report', 'ran', 'ask', 'keep'].some((prop) => props[prop] !== undefined) ? ['failure, report, ran, ask and keep are for one button; in a list, it asks once for the records chosen and its toast says how it went on each'] : []
}

export const blockProblems = (node: LayoutNode, scope: Scope, { links = true, pageActions = new Set<string>() }: { links?: boolean; pageActions?: ReadonlySet<string> } = {}): string[] => {
  const spec = blockSpecs[node.type]
  if (node.custom || !spec) return []
  return [
    ...propProblems(spec, node.props, node.children.length),
    ...recordProblems(node, scope, pageActions),
    ...(node.type === 'Stat' ? statProblems(node) : []),
    ...(node.type === 'Chart' ? chartStructureProblems(node) : []),
    ...(node.type === 'Link' ? linkProblems(node) : []),
    ...(node.type === 'Link' && node.props.logoAlone === true && node.props.logo === undefined ? ['logoAlone shows its logo alone; give it one with logo'] : []),
    ...(node.type === 'Input' && patternProblem(node.props.pattern) !== undefined ? [patternProblem(node.props.pattern)!] : []),
    // @form.<state> reads the form's own state, so no input takes one of those names
    ...((formInputTypes.has(node.type) || node.type === 'CreateCount') && isFormState(typeof node.props.name === 'string' ? node.props.name : undefined) ? [`"${String(node.props.name)}" is the name of the form's own state, @form.${String(node.props.name)}; give the input another name`] : []),
    ...(node.type === 'FieldInput' && isFormState(typeof node.props.source === 'string' ? node.props.source : undefined) ? [`"${String(node.props.source)}" is the name of the form's own state, @form.${String(node.props.source)}, so a create page cannot ask for a field of that name; rename the field`] : []),
    ...(node.type === 'Page' && typeof (node.props.organization as { param?: unknown } | undefined)?.param === 'string' && !(Array.isArray(node.props.params) && node.props.params.includes((node.props.organization as { param: string }).param)) ? ['organization: its param is one the page reads, so name it in params too'] : []),
    ...(node.type === 'Link' && node.props.reload === true && node.props.to === undefined ? ['reload loads a page of the app in full; it goes with to'] : []),
    // A link's or an action's logo, such as another app's beside its name in a menu
    ...(node.type === 'Link' || node.type === 'Action' ? pictureProblems('logo', node.props.logo) : []),
    ...(node.type === 'Action' ? listFailureProblems(node, scope) : []),
    ...(links && node.type === 'LinkedRecord' && isLink(node) ? nestedLinkProblems(node) : []),
    ...listProblems(node, scope),
    ...(node.type === 'Image' ? imageProblems(node) : []),
    ...(node.type === 'ImageOverlay' ? pictureProblems('src', node.props.src) : []),
    ...(node.type === 'CopyButton' ? copyButtonProblems(node) : []),
    ...(node.type === 'StepUp' && typeof node.props.minutes === 'number' && node.props.minutes > 1440 ? ['"minutes" is how recent the confirmation must be, at most 1440, a day'] : []),
    ...(node.type === 'Menu' ? menuProblems(node, scope) : []),
    ...(node.type === 'Banner' ? bannerProblems(node) : []),
    ...(node.type === 'Reveal' ? revealShapeProblems(node) : []),
    ...(node.type === 'Text' ? textProblems(node) : []),
    ...detailsProblems(node),
    ...inlineFieldProblems(node),
    ...switchProblems(node),
    ...placeholderProblems(node),
    ...conditionProblems(node),
  ]
}

// A `Show`'s or `Match`'s condition parses; its `{{path}}` slots stand in for values, which the page fills before it evaluates the condition
const conditionProblems = (node: LayoutNode): string[] => {
  if (node.type !== 'Show' && node.type !== 'Match' && node.type !== 'Refresh') return []
  return (['when', 'until'] as const).flatMap((prop) => {
    if (typeof node.props[prop] !== 'string') return []
    const parsed = parseCondition(sampleSlots(node.props[prop]).text)
    return parsed.ok ? [] : [`"${prop}" is not a valid condition: ${parsed.message}`]
  })
}

/**
 * Checks a page's tree without the models: the root is one `Page`, every built-in element has known props of the right
 * kind, elements that show a record's fields sit inside one, tabs are placed as their address needs, and conditions
 * parse. Returns the problems, each with where it is. With `scope.root`, it is a record page's tree (`l.blocks`), whose
 * root is any element but a `Page`, inside the page's own record, and which sets no address of its own. With `dialog`,
 * it is a dialog's tree, which takes the dialog's own blocks too; with `card`, a card's tree, which takes the card's. With
 * `slot`, it is a shell tree (`shell()`), whose root is any element but a `Page`, outside any record, and which sets no
 * address of its own. With `focus`, it is a record's focus tree, rooted in a `FocusPage`, which takes the parts that fill
 * one.
 */
export const structureProblems = (tree: LayoutNode, scope: Scope = pageScope, { dialog = false, card = false, slot = false, create = false, focus = false, pageActions }: { dialog?: boolean; card?: boolean; slot?: boolean; create?: boolean; focus?: boolean; pageActions?: ReadonlySet<string> } = {}): string[] => {
  const problems: string[] = []
  const record = scope.root !== undefined
  const mail = !tree.custom && tree.type === 'Email'
  if (!record && !slot && !create && (tree.custom || tree.type !== 'Page')) problems.push(`the root element is <${tree.type}>, it must be <Page>`)
  if (focus && (tree.custom || tree.type !== 'FocusPage')) problems.push(`the root element is <${tree.type}>, it must be <FocusPage>`)
  walkTree(tree, (node, { path, scope }) => {
    const report = (problem: string) => problems.push(`${path}: ${problem}`)
    // A named tree's use is checked where the server expands it, and its body after
    if (node.tree) return
    if (record) recordTreeProblems(node).forEach(report)
    if (slot) slotTreeProblems(node).forEach(report)
    mailProblems(node, mail).forEach(report)
    focusProblems(node, tree, focus).forEach(report)
    if (node.custom) return
    if (!blockSpecs[node.type]) return report(`<${node.type}> is not a block: write a piece of your own as a named tree(), or a visual no block draws as a frame() element`)
    if (!record && !slot && node.type === 'Page' && node !== tree) report('<Page> is only allowed as the root')
    if (node.type === 'Email' && node !== tree) report('<Email> is only allowed as the root')
    if (node.type === 'Dialog' && node !== tree) report('<Dialog> is only allowed as the root of a dialog()')
    // A create page reads functions as a dialog does, and asks for its record's fields rather than for inputs
    const inForm = scope.form?.page === true
    // A function read draws anywhere, read once for its block: never once per row of a list around it
    if (!dialog && !inForm && dialogOnlyTypes.has(node.type) && node.type !== 'FunctionData') report(`<${node.type}> sits only in a dialog or a page's <Form>: write it in a dialog('<name>', <Dialog>...</Dialog>) or a <Form>`)
    if (node.type === 'FunctionData' && scope.stack.some((frame) => frame.repeated)) report('<FunctionData> reads its function once for the block, so it sits in no row of a CardRow, a RecordRepeater or a graph\'s nodes; put it around them')
    if (node.type === 'Form' && (dialog || create || inForm)) report('<Form> sits on a page, not in a dialog, a create page or another <Form>')
    if (node.type === 'Answered' && !inForm) report('<Answered> sits only in a page\'s <Form>, as what it shows once sent')
    if (node.type === 'AnswerAgain' && !scope.stack.some((frame) => frame.block.startsWith('<Answered'))) report('<AnswerAgain> sits only in a <Form>\'s <Answered>, whose form it starts again')
    if (node.type === 'CreatePage' && node !== tree) report("<CreatePage> is only allowed as the root of a view's createPage(...)")
    if (node.type === 'FileInput' && create && ['query', 'required', 'send'].some((prop) => node.props[prop] !== undefined)) report('<FileInput> takes query, required and send in a page\'s <Form>, which keeps the file; a create page reads it once')
    if (!create && createPageOnlyTypes.has(node.type) && node.type !== 'CreatePage' && !(node.type === 'FileInput' && inForm)) report(`<${node.type}> sits only in a create page: write it in view('<resource>').createPage(<CreatePage>...</CreatePage>)`)
    // A connection's answer goes to the form around it, or to the record page whose address the site returns to
    if (node.type === 'Connect' && !create && !dialog && !inForm && !record) report("<Connect> sits in a create page, a dialog, a page's <Form> or a record page's blocks, whose form or record keeps what the site answers")
    if (node.type === 'Connect' && record && !create && typeof node.props.name === 'string') {
      const problem = tabAddressProblem({ param: node.props.name })
      if (problem) report(`"name" ${problem.slice('"param" '.length)}, as it marks the record's address the site returns to`)
    }
    if (!create && !record && node.type === 'FieldInput') report("<FieldInput> sits only in a create page or a record page's blocks, which have a record's form")
    if (!card && cardBlockTypes.has(node.type)) report(`<${node.type}> draws only in a card's tree: d.cards(fields, { card: <tree> })`)
    if (listPageBlockTypes.has(node.type)) report(`<${node.type}> draws only in a list page's tree`)
    if (recordPageBlockTypes.has(node.type)) report(`<${node.type}> draws only in a record page's tree`)
    blockProblems(node, scope, { ...(pageActions && { pageActions }) }).forEach(report)
  }, { path: label(tree), scope })
  // The actions and reads its state paths name are its own; a dialog's actions are the page's that opens it
  problems.push(...stateNameProblems(tree, { actions: !dialog }).map((problem) => `${label(tree)}: ${problem}`))
  problems.push(...overlayProblems(tree))
  if (create) return [...problems, ...stepsProblems(tree)]
  if (record) return [...problems, ...recordTabsProblems(tree)]
  return slot ? problems : [...problems, ...tabsProblems(tree), ...pageParamProblems(tree)]
}

/** Checks an email's tree, rooted in an `Email`, as a record page's is checked inside its data: the blocks it draws, their props and conditions. */
export const mailTreeProblems = (tree: LayoutNode): string[] => [...structureProblems(tree, { stack: [], root: 'data' }), ...browserStateProblems(tree).map((problem) => `${label(tree)}: ${problem}`)]
