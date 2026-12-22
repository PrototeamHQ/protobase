import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { functionItemsOf, scopeValue, type ItemsInputProps, type ValueScope } from '@protobase/layout'
import { fillText, flowBody, valueText, wholePlaceholder } from '@protobase/schema/internal'
import { useResourceClient } from '../../data/api-provider'
import { Button } from '../../primitives/button'
import { Segmented } from '../../primitives/segmented'
import { Field } from '../../record-view'
import { useAppTexts } from '../pages/app-texts'
import { propsOf, type BlockProps } from '../pages/blocks/block-props'
import { RecordScope, useScopeStack } from '../pages/record-scope'
import { useStackConditions } from '../pages/use-conditions'
import { errorText, failureErrors } from './form-errors'
import { ItemFormProvider, itemValues, useFlowForm, useFormInput, useItemPrefix } from './flow-form'
import { filledValue, useValueScope } from './form-scope'
import { functionReadKey, queryText } from './flow-steps'
import { distinctKeys, placesBefore } from './items-moved'
import { text } from './messages'

type Item = Record<string, unknown>

const isItem = (value: unknown): value is Item => typeof value === 'object' && value !== null && !Array.isArray(value)

// One page of items a function answers: a list, the only page, or `{ items, total?, next_page_token? }`
const pageOf = (answer: unknown): { items: Item[]; total?: number; next?: string } => {
  if (Array.isArray(answer)) return { items: answer.filter(isItem) }
  const page = isItem(answer) ? answer : {}
  const next = typeof page.next_page_token === 'string' && page.next_page_token !== '' ? page.next_page_token : undefined
  return { items: Array.isArray(page.items) ? page.items.filter(isItem) : [], ...(typeof page.total === 'number' && { total: page.total }), ...(next !== undefined && { next }) }
}

// The items, from a slot or page by page from a function, with how many there are and how to read more
const useItems = (node: BlockProps['node'], scope: ValueScope) => {
  const from = functionItemsOf(node)
  const resource = useScopeStack().find((frame) => 'model' in frame)?.model.name ?? ''
  const client = useResourceClient(resource)
  const called = from?.function ?? ''
  const query = useMemo(() => queryText(Object.fromEntries(Object.entries(from?.query ?? {}).map(([name, value]) => [name, filledValue(scope, value, wholePlaceholder)]))), [JSON.stringify(from?.query ?? {}), scope])
  // A body is posted, a page token among it, so nothing it holds goes into an address
  const sent = useMemo(() => (from?.body === undefined ? undefined : flowBody(from.body, (path) => scopeValue(scope, path))), [JSON.stringify(from?.body ?? null), scope])
  const read = useInfiniteQuery({
    queryKey: [...functionReadKey(resource, called, query), 'items', sent ?? null],
    queryFn: async ({ pageParam }) =>
      pageOf(
        sent === undefined
          ? await client.invoke<unknown>(called, { query: { ...query, ...(pageParam !== undefined && { page_token: pageParam }) } })
          : await client.invoke<unknown>(called, { method: 'POST', body: { ...sent, ...(pageParam !== undefined && { page_token: pageParam }) } }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next,
    enabled: from !== undefined,
    retry: false,
  })
  if (!from) {
    const listed = filledValue(scope, node.props.items, wholePlaceholder)
    // What the list belongs to, where the block says so (`listKey`); without it only a list that grew is still the same
    return { held: listed, items: Array.isArray(listed) ? listed.filter(isItem) : [], readOf: JSON.stringify([filledValue(scope, node.props.listKey, wholePlaceholder) ?? null]), growsOnly: node.props.listKey === undefined }
  }
  const pages = read.data?.pages ?? []
  // Which read the items come from: another query reads other items
  const readOf = JSON.stringify([called, query, sent ?? null])
  return { items: pages.flatMap((page) => page.items), total: pages.at(-1)?.total, more: read.hasNextPage ? () => void read.fetchNextPage() : undefined, loading: read.isFetching, error: read.error, readOf }
}

/**
 * An `ItemsInput` block: each item under its title and detail, a Yes and No to tick it, or why it cannot be, and while
 * it is ticked its inputs, its own. Its form value is the items ticked, each with its inputs' values on top. Items a
 * function answers come in pages: "N of M" over a button that reads more, with what went wrong there.
 */
export const ItemsInputBlock = ({ node, children, className }: BlockProps) => {
  const props = propsOf<ItemsInputProps>(node)
  const scope = useValueScope()
  const texts = useAppTexts()
  const form = useFlowForm()
  const input = useFormInput(props.name, { label: typeof props.label === 'string' ? props.label : '', required: props.required === true, fallback: undefined })
  const { items, total, more, loading, error, readOf, growsOnly = false, held } = useItems(node, scope)
  // Which items are ticked, by their place, and which cannot be
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set())
  const [blocked, setBlocked] = useState<ReadonlySet<number>>(new Set())
  // Which list these are: another one's rows are drawn anew, so nothing an inner list ticked stays in them
  const [list, setList] = useState(0)
  // An item's inputs go by its place in the form, under the item this list sits in, if any
  const outer = useItemPrefix()
  const prefix = (index: number) => `${outer}${props.name}.${index}.`
  // Items new to the list start ticked when it says they do. An item read again keeps its tick and answers wherever it
  // now stands, told by its `itemKey`, or without one while all it holds is the same; items of another list, read with
  // another query or under another `listKey`, are others, which start afresh though their keys be the same. Whether one
  // can be ticked each row says itself, from its own item.
  const listed = JSON.stringify(items.map((item) => JSON.stringify(props.itemKey === undefined ? item : (item[props.itemKey] ?? item))))
  const keys = JSON.parse(listed) as string[]
  const before = useRef<{ keys: string[]; of: string; held: unknown; leaving: boolean }>({ keys: [], of: readOf, held, leaving: false })
  useLayoutEffect(() => {
    const { keys: known, of, held: was, leaving } = before.current
    const grown = known.every((key, at) => keys[at] === key)
    // The `listKey` may change before the slot holds the list it names, which is there once the slot holds another array:
    // what is ticked until then is still the old list's. A function's items change with its query, so it has none to wait for.
    const arrived = leaving && held !== was
    const other = readOf !== of || arrived || (growsOnly && !grown)
    before.current = { keys, of: readOf, held, leaving: !arrived && held === was && held !== undefined && (leaving || readOf !== of) }
    const places = placesBefore(other ? [] : known, keys)
    if (other) setList((current) => current + 1)
    if (other || !grown) moveAnswers(places)
    setTicked((known) => new Set(places.flatMap((from, at) => ((from === undefined ? props.ticked === true : known.has(from)) ? [at] : []))))
  }, [listed, readOf, held])
  // What was answered in each item goes with it to its place now, and goes with an item that left
  const moveAnswers = (places: ReadonlyArray<number | undefined>) => {
    const answers = Object.entries(form?.chosen ?? {})
    for (const [name] of answers) if (name.startsWith(`${outer}${props.name}.`)) form?.clear(name)
    for (const [at, from] of places.entries()) {
      if (from === undefined) continue
      for (const [name, answer] of answers) if (name.startsWith(prefix(from))) form?.choose(`${prefix(at)}${name.slice(prefix(from).length)}`, answer)
    }
  }
  const rowKeys = distinctKeys(keys)
  const picking = props.pick !== false
  const value = items.flatMap((item, index) => ((ticked.has(index) || !picking) && !blocked.has(index) ? [{ ...item, ...itemValues(form?.values ?? {}, prefix(index)) }] : []))
  const valueKey = JSON.stringify(value)
  useEffect(() => {
    if (JSON.stringify(input.value ?? []) !== valueKey) input.choose(value)
  }, [valueKey])
  const fieldError = input.errors.map((entry) => errorText(entry, texts)).join(' ') || undefined
  const shown = (value: unknown) => (typeof value === 'string' ? value : undefined)
  return (
    <div className={className ?? 'flex flex-col gap-4'}>
      <Field name={props.name} label={shown(props.label) ?? ''} labelHidden={props.label === false} required={props.required === true} help={shown(props.help)} error={fieldError}>
        <div className="flex flex-col divide-y divide-border rounded-lg border">
          {items.map((item, index) => (
            <ItemRow
              key={`${list} ${rowKeys[index]}`}
              node={node}
              item={item}
              inputs={children}
              prefix={prefix(index)}
              ticked={ticked.has(index) || !picking}
              picking={picking}
              onTick={(on) => setTicked((known) => (on ? new Set(known).add(index) : new Set([...known].filter((at) => at !== index))))}
              onBlocked={(cannot) => setBlocked((known) => (cannot === known.has(index) ? known : cannot ? new Set(known).add(index) : new Set([...known].filter((at) => at !== index))))}
            />
          ))}
        </div>
      </Field>
      {(more !== undefined || error) && (
        <Field name={`${props.name}-more`} label={total !== undefined && props.countText !== undefined ? props.countText.replaceAll('{shown}', String(items.length)).replaceAll('{total}', String(total)) : total === undefined ? text('itemsShown', { count: items.length }) : text('itemsOf', { count: items.length, total })} error={error ? failureErrors(error).map((entry) => errorText(entry, texts)).join(' ') : undefined}>
          <div>
            <Button type="button" variant="secondary" className="max-sm:min-h-11" loading={loading} onClick={more}>
              {shown(props.more) ?? text('moreChoices')}
            </Button>
          </div>
        </Field>
      )}
    </div>
  )
}

type ItemRowProps = { node: BlockProps['node']; item: Item; inputs: BlockProps['children']; prefix: string; ticked: boolean; picking: boolean; onTick: (on: boolean) => void; onBlocked: (blocked: boolean) => void }

// One item: its title and detail, and a Yes and No, or why it cannot be ticked; its inputs while ticked
const ItemRow = ({ node, item, inputs, prefix, ticked, picking, onTick, onBlocked }: ItemRowProps) => {
  const props = propsOf<ItemsInputProps>(node)
  const stack = useScopeStack()
  const inner = [...stack, { item }]
  const [cannot] = useStackConditions(typeof props.blocked === 'string' ? [props.blocked] : [], inner)
  const isBlocked = cannot === true
  useLayoutEffect(() => onBlocked(isBlocked), [isBlocked, prefix])
  const filled = (shown: unknown) => (typeof shown === 'string' ? fillText(shown, (path) => valueText(scopeValue({ stack: [{ record: item }] }, path))) : undefined)
  const tick = typeof props.tick === 'string' ? props.tick : text('includeItem')
  return (
    <RecordScope value={{ item }}>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-1">
          {filled(props.heading) && <p className="font-medium text-foreground">{filled(props.heading)}</p>}
          {filled(props.detail) && <p className="text-sm text-muted-foreground">{filled(props.detail)}</p>}
        </div>
        {isBlocked ? (
          <p className="text-sm text-muted-foreground">{filled(props.blockedText)}</p>
        ) : !picking ? null : (
          <Field name={`${prefix}ticked`} label={tick}>
            <Segmented label={tick} value={ticked ? 'true' : 'false'} options={[{ value: 'true', label: text('yes') }, { value: 'false', label: text('no') }]} onChange={(next) => onTick(next === 'true')} />
          </Field>
        )}
        {ticked && !isBlocked && <ItemFormProvider value={{ prefix }}>{inputs}</ItemFormProvider>}
      </div>
    </RecordScope>
  )
}
