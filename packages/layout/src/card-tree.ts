import { parseFilter, type ResourceModel } from '@protobase/schema'
import { parseTemplatePath } from '@protobase/schema/internal'
import { cardBlockTypes } from './card-blocks'
import { cardListLimit, cardPageSize, countTie, datedTie } from './card-batches'
import { defaultSource } from './list-blocks'
import { treeFindings, type Findings, type PageCheckInput } from './check-page'
import { structureProblems } from './check-structure'
import { inlineFieldTypes } from './inline-fields'
import type { LayoutNode } from './node'
import { ownName, ownTreeCounts, ownTreeFields, ownTreePaths, withoutEmpty } from './own-record-tree'
import type { CallerAccess } from './prune-page'
import { pruneRecordBlocks } from './record-blocks'
import { renderText } from './text/render-text'
import type { TextOptions } from './text/text-form'
import { walkTree } from './walk'
import { sampleSlots } from './filter-slots'

// A card's block tree (`d.cards(fields, { card: <tree> })`, `d.board(fields, { card: <tree> })`) is drawn once per
// record of the list's own read, with that record as `@root`, wherever the list's card shows: its cards, its board, the
// card a map marker opens and a row of cards. So it reads only the record's own fields, its relations' names and its
// lookups, which that one read selects: nothing it draws reads anything of its own.

/** The list blocks a card may hold, each read once for its page of cards. */
const cardListBlocks: ReadonlySet<string> = new Set(['ReferenceManyField', 'ReferenceArrayField'])

/** The blocks a card's tree may hold. */
export const cardBlocks: ReadonlySet<string> = new Set(['Field', ...inlineFieldTypes, 'Row', 'Column', 'Box', 'Text', 'Show', 'Switch', 'Match', 'Progress', 'Image', 'Link', 'Action', ...cardBlockTypes, ...cardListBlocks, 'RecordsIterator', 'Stat'])

// What a page of cards reads once for all its cards, each its own rows of it (see `pageBatches`)
const listProblems = (node: LayoutNode, nested: boolean, models: Readonly<Record<string, ResourceModel>>): string[] => {
  const { props } = node
  if (cardListBlocks.has(node.type)) {
    if (nested) return [`a card reads its lists once for its page of cards, so a <${node.type}> sits in no other list`]
    return [
      ...(typeof props.perPage === 'number' && props.perPage <= cardListLimit ? [] : [`a list in a card names its perPage, at most ${cardListLimit}, so a page of ${cardPageSize} cards reads it in one page of the API`]),
      ...(props.pagination === undefined ? [] : ['a list in a card reads no further page of its own']),
      ...(ownName(typeof props.source === 'string' ? props.source : defaultSource) === undefined ? [`a list in a card is tied to a field of the card's record, and "${String(props.source)}" is none`] : []),
    ]
  }
  if (node.type !== 'Stat' || props.resource === undefined) return []
  if (nested) return ['a card counts once for its page of cards, so a counting <Stat> sits in no list']
  // A filter that does not parse says so here, before its tie is read
  // As the API reads it, so its own functions, such as regex(), pass
  if (typeof props.filter === 'string' && !parseFilter(sampleSlots(props.filter).text).ok) return [`a <Stat>'s filter "${props.filter}" is no valid filter`]
  const tie = countTie(typeof props.filter === 'string' ? props.filter : undefined)
  if (!tie) return ["a <Stat> in a card counts the records tied to the card's record, so its filter is one `field = {{name}}` of the card's own field, and terms without `{{…}}`"]
  const counted = models[String(props.resource)]
  return counted && datedTie(counted, tie.by) ? [`a <Stat> in a card counts once for its page of cards, grouped by its tie, and "${tie.by}" is a date or a time, which a count groups by period`] : []
}

const blockList = [...cardBlocks].map((name) => `<${name}>`).join(', ')

// Why a path is not one the card's record holds: through a relation, or of no record of the card's
const pathProblem = (written: string) => {
  const parsed = parseTemplatePath(written)
  if (parsed && parsed.kind === 'context' && parsed.up === 0 && parsed.names.length > 1) return `a card reads only its record's own fields, and "${written}" reads through a relation, which takes a read per card; a lookup field reads it with the list`
  return `a card reads only its record's own fields, and "${written}" is none`
}

/** What keeps a tree from drawing in a card of `model`'s records: a block that does not fit one, or a read of its own. */
const cardProblems = (tree: LayoutNode, model: ResourceModel, models: Readonly<Record<string, ResourceModel>>) => {
  const isField = (name: string) => Object.hasOwn(model.fields, name)
  const problems: string[] = []
  walkTree(tree, (node, { path, scope }) => {
    if (node.custom || !cardBlocks.has(node.type)) {
      problems.push(`${path}: <${node.type}> does not fit a card, which holds only ${blockList} and text`)
      return
    }
    problems.push(...listProblems(node, scope.list !== undefined || scope.stack.length > 0, models).map((problem) => `${path}: ${problem}`))
    if (node.type === 'Image' && node.props.function !== undefined) problems.push(`${path}: an <Image function> calls its function once per card; a card's picture takes \`src\``)
    if (node.type === 'Action' && node.props.resource !== undefined && node.props.resource !== model.name) problems.push(`${path}: a card's action runs on its record, so it names no other resource`)
    for (const counted of ownTreeCounts(node, isField)) problems.push(`${path}: a card reads only its record's own fields, so it cannot count "${counted}"`)
    for (const written of ownTreePaths(node, isField)) if (ownName(written) === undefined) problems.push(`${path}: ${pathProblem(written)}`)
  })
  return problems
}

/** What is wrong with a card's tree for the records of `resource`, and the names in it a nearer record shadows. */
export const cardTreeFindings = (tree: LayoutNode, resource: string, input: PageCheckInput): Findings => {
  const model = input.models[resource]
  if (!model) return { problems: [`"${resource}" is not a resource`], warnings: [] }
  const own = cardProblems(tree, model, input.models)
  if (own.length > 0) return { problems: own, warnings: [] }
  // Checked as a record page's tree is, inside the card's record, with the card's own blocks too
  const structure = structureProblems(tree, { stack: [], root: resource }, { card: true })
  if (structure.length > 0) return { problems: structure, warnings: [] }
  return treeFindings(tree, { ...input, root: resource })
}

/** The fields of `model` a card's tree reads, which the list's read selects for it. */
export const cardTreeFields = (tree: LayoutNode, model: ResourceModel): string[] => ownTreeFields(tree, model)

const cardContainers: ReadonlySet<string> = new Set(['Row', 'Column', 'Box', 'Match'])

/** A card's tree as one caller may see it, without containers left empty; `undefined` when nothing of it is left. */
export const pruneCardTree = (tree: LayoutNode, resource: string, access: CallerAccess): LayoutNode | undefined => {
  const pruned = pruneRecordBlocks(tree, resource, access)?.tree
  return pruned && withoutEmpty(pruned, cardContainers)
}

/** The Markdown text of one record's card, as clients that draw no blocks show it. */
export const cardText = (tree: LayoutNode, record: Record<string, unknown>, options: Omit<TextOptions, 'record'> = {}): string => renderText(tree, { ...options, record })
