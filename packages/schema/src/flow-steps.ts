import { addressPlaceholders } from './address-template'
import { fillPlaceholders, parseTemplatePath, templatePlaceholders, wholePlaceholder } from './template-path'
import type { FlowStep } from './model'

// The steps of a flow action: which dialog each opens, which function each calls and where the last goes, and a call's
// body filled from the record, the dialog's inputs (`@form`), its function reads and the named calls' answers (`@data`).

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  return isObject(value) ? Object.values(value).flatMap(strings) : []
}

/** The paths of every `{{…}}` in a call's body, as written. */
export const bodyPaths = (body: Record<string, unknown> | undefined) => strings(body ?? {}).flatMap(templatePlaceholders)

/** The paths of every `{{…}}` a step fills: a call's body, a dialog's buttons' calls' bodies, or where a go step sends the person. */
export const stepPaths = (step: FlowStep) => {
  if ('dialog' in step) return (step.buttons ?? []).flatMap((button) => button.calls.flatMap((call) => bodyPaths(call.body)))
  if ('go' in step) return typeof step.go === 'string' ? templatePlaceholders(step.go) : addressPlaceholders(step.go)
  if ('switchOrganization' in step) return templatePlaceholders(step.switchOrganization)
  return [...bodyPaths(step.body), ...(step.failed ? [...templatePlaceholders(step.failed.text), ...(step.failed.to ? addressPlaceholders(step.failed.to) : [])] : [])]
}

const stepShape = "a step is { dialog: '<name>', buttons?, when? }, { call: '<function>', body?, name?, when?, failed? }, { switchOrganization } or { go, newTab?, replace?, reload? }"

const buttonShape = "a dialog's button is { label, calls: [{ call: '<function>', body?, name? }], ran?, refused?, sending?, failure?: 'line', place?: 'start', checks?: false }"

// A button beside a dialog's own: its text, and at least one call, each a function, a body and a name its own lines read
const isLines = (value: unknown) => typeof value === 'string' || (Array.isArray(value) && value.every((line) => isObject(line) && typeof line.text === 'string' && (line.when === undefined || typeof line.when === 'string') && Object.keys(line).every((key) => key === 'when' || key === 'text')))
const buttonErrors = (buttons: unknown): string[] => {
  if (!Array.isArray(buttons)) return ['"buttons" is a list of { label, calls }']
  return buttons.flatMap((button, index) => {
    const at = `button ${index + 1}`
    if (!isObject(button) || typeof button.label !== 'string' || button.label === '' || (button.ran !== undefined && !isLines(button.ran)) || (button.refused !== undefined && !isLines(button.refused)) || (button.sending !== undefined && typeof button.sending !== 'string') || (button.failure !== undefined && button.failure !== 'line') || (button.place !== undefined && button.place !== 'start') || (button.checks !== undefined && button.checks !== false) || Object.keys(button).some((key) => !['label', 'calls', 'ran', 'refused', 'sending', 'failure', 'place', 'checks'].includes(key))) return [`${at}: ${buttonShape}`]
    if (!Array.isArray(button.calls) || button.calls.length === 0) return [`${at} "${button.label}": ${buttonShape}, with at least one call`]
    return button.calls.flatMap((call: unknown) =>
      !isObject(call) || typeof call.call !== 'string' || call.call === '' || Object.keys(call).some((key) => key !== 'call' && key !== 'body' && key !== 'name') || (call.name !== undefined && typeof call.name !== 'string') || (call.body !== undefined && !isObject(call.body)) ? [`${at} "${button.label}": ${buttonShape}`] : [],
    )
  })
}

/**
 * Why a go step's `go` cannot be used: a URL that starts with fixed text is an `https:` or `mailto:` one, and a place in
 * the app is written as an address. One that starts with a slot is known only as the flow goes, which checks it then.
 */
export const goError = (go: unknown, newTab: unknown) => {
  if (newTab !== undefined && typeof newTab !== 'boolean') return '"newTab" is true or false'
  if (isObject(go)) return typeof go.kind === 'string' ? undefined : "go is a URL or an address, such as { kind: 'record', resource: 'orders', key: '{{@data.order.id}}' }"
  if (typeof go !== 'string' || go === '') return "go is a URL or an address, such as { kind: 'record', resource: 'orders', key: '{{@data.order.id}}' }"
  // A slot is known only as the flow goes, which checks it then; one followed by more text would be refused there
  if (/^\{\{[^{}]+\}\}$/.test(go) || /^(https:\/\/|mailto:)/i.test(go)) return undefined
  if (go.startsWith('{{')) return `go "${go}" starts with a slot and goes on; give the whole URL in one slot, such as "{{@data.checkout.url}}", and add to it in the function that answers it`
  return `go "${go}" is no https: or mailto: URL; a place in the app goes as an address, such as { kind: 'record', resource: 'orders', key: '{{@data.order.id}}' }`
}

// A go step that loads its place in full stays in this tab, and loads a place in the app, as a URL elsewhere always is
const reloadError = (step: { go: unknown; newTab?: unknown; reload?: unknown }) => {
  if (step.reload === undefined) return undefined
  if (typeof step.reload !== 'boolean') return '"reload" is true or false'
  if (step.reload && step.newTab === true) return 'reload loads the place in this tab, newTab in a tab of its own, which loads it in full already; keep one'
  if (step.reload && typeof step.go === 'string' && /^(https:\/\/|mailto:)/i.test(step.go)) return 'reload loads a place in the app in full; an https: or mailto: URL leaves it, which loads in full already'
  return undefined
}

// A go step that goes in place stays in this tab, and goes to a place in the app
const replaceError = (step: { go: unknown; newTab?: unknown; replace?: unknown }) => {
  if (step.replace === undefined) return undefined
  if (typeof step.replace !== 'boolean') return '"replace" is true or false'
  if (step.replace && step.newTab === true) return 'replace goes in place of this page, newTab in a tab of its own; keep one'
  if (step.replace && typeof step.go === 'string' && /^(https:\/\/|mailto:)/i.test(step.go)) return 'replace goes in place of this page to a place in the app; an https: or mailto: URL leaves it'
  return undefined
}

// How a call's failure ends the flow: its words, and a link with a place in the app, both or neither
const failedError = (failed: unknown) => {
  if (failed === undefined) return undefined
  if (!isObject(failed) || typeof failed.text !== 'string' || failed.text.trim() === '' || Object.keys(failed).some((key) => !['text', 'link', 'to'].includes(key))) return '"failed" is { text, link?, to? }: the words the flow ends in when the call fails'
  if ((failed.link === undefined) !== (failed.to === undefined)) return '"failed" takes a link and its place in the app together: { link, to }'
  if (failed.link !== undefined && (typeof failed.link !== 'string' || failed.link.trim() === '')) return '"failed"\'s link is its text'
  return failed.to === undefined || isObject(failed.to) ? undefined : '"failed"\'s to is an address in the app, such as { kind: \'record\', resource: \'apps\', key: \'{{@data.app.id}}\' }'
}

const callError = (step: Record<string, unknown>, keys: string[], named: ReadonlySet<string>) => {
  if (typeof step.call !== 'string' || step.call === '' || keys.some((key) => key !== 'call' && key !== 'body' && key !== 'name' && key !== 'when' && key !== 'failed')) return stepShape
  if (step.when !== undefined && (typeof step.when !== 'string' || step.when.trim() === '')) return '"when" is a condition, such as @form.plan = \'pro\''
  if (step.body !== undefined && !isObject(step.body)) return '"body" is an object of the values the call posts'
  const failed = failedError(step.failed)
  if (failed) return failed
  if (step.name === undefined) return undefined
  if (typeof step.name !== 'string' || step.name === '') return '"name" names the call\'s answer for the steps after it, such as \'signin\''
  return named.has(step.name) ? `another call is named "${step.name}" already` : undefined
}

/**
 * Why a flow's steps cannot run: none at all, a step that is not `{ dialog }`, `{ call }` or `{ go }`, a go step that is
 * not the last or whose URL is no `https:` one, two calls of one name, a slot that holds no path, or a step that reads
 * `@form` or `@data` before any dialog asked for them or a named call answered them.
 */
export const flowStepErrors = (steps: readonly FlowStep[]): string[] => {
  if (steps.length === 0) return ['a flow takes at least one step']
  let dialogs = 0
  const named = new Set<string>()
  return steps.flatMap((step, index) => {
    const at = `step ${index + 1}`
    const keys = Object.keys(step)
    if ('dialog' in step) {
      dialogs += 1
      if (keys.some((key) => key !== 'dialog' && key !== 'buttons' && key !== 'when') || typeof step.dialog !== 'string' || step.dialog === '') return [`${at}: a dialog step is { dialog: '<name>', buttons?, when? }`]
      if (step.when !== undefined && (typeof step.when !== 'string' || step.when.trim() === '')) return [`${at}: "when" is a condition, such as @data.choice.asks_production = true`]
      if (step.when !== undefined && dialogs === 1) return [`${at}: the flow's first dialog always opens, so it takes no "when"`]
      const buttons = step.buttons === undefined ? [] : buttonErrors(step.buttons).map((error) => `${at}: ${error}`)
      if (buttons.length > 0) return buttons
      return stepPaths(step).flatMap((path) => (parseTemplatePath(path) ? [] : [`${at}: "{{${path}}}" holds no path; write a field's name, @form.<input> or @data.<name>.<key>`]))
    }
    if ('switchOrganization' in step) {
      if (keys.length !== 1 || typeof step.switchOrganization !== 'string' || step.switchOrganization === '') return [`${at}: a switch step is { switchOrganization: '{{organization_id}}' }, the organization's id`]
    }
    const isGo = 'go' in step && !('call' in step)
    const isSwitch = 'switchOrganization' in step
    const shape = isSwitch ? undefined : isGo ? (keys.some((key) => key !== 'go' && key !== 'newTab' && key !== 'replace' && key !== 'reload') ? stepShape : (goError(step.go, step.newTab) ?? replaceError(step) ?? reloadError(step))) : callError(step as Record<string, unknown>, keys, named)
    if (shape) return [`${at}: ${shape}`]
    const last = isGo && index !== steps.length - 1 ? [`${at}: a go step ends the flow, so it comes last`] : []
    const what = isGo || isSwitch ? 'step' : 'call'
    const reads = stepPaths(step).flatMap((path) => {
      const parsed = parseTemplatePath(path)
      if (!parsed) return [`${at}: "{{${path}}}" holds no path; write a field's name, @form.<input> or @data.<name>.<key>`]
      if (dialogs > 0 || parsed.kind !== 'data') return []
      if (parsed.variable === 'form') return [`${at}: "{{${path}}}" reads a dialog, and no dialog step comes before this ${what}`]
      if (parsed.variable !== 'data' || named.has(parsed.names[0] ?? '')) return []
      return [`${at}: "{{${path}}}" reads a dialog or a named call, and neither comes before this ${what}`]
    })
    if ('call' in step && step.name !== undefined) named.add(step.name)
    return [...last, ...reads]
  })
}

const hasValue = (value: unknown) => value !== undefined && value !== null

const textOf = (value: unknown) => (!hasValue(value) ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value))

// Only a whole slot without a value is left out, of a list or an object; a `null` the body writes is posted as it is
const emptySlot = (item: unknown, filled: unknown) => typeof item === 'string' && wholePlaceholder(item) !== undefined && !hasValue(filled)

const fillValue = (value: unknown, lookup: (path: string) => unknown): unknown => {
  if (typeof value === 'string') {
    const whole = wholePlaceholder(value)
    return whole === undefined ? fillPlaceholders(value, (path) => textOf(lookup(path))) : lookup(whole)
  }
  if (Array.isArray(value))
    return value.flatMap((item) => {
      const filled = fillValue(item, lookup)
      return emptySlot(item, filled) ? [] : [filled]
    })
  if (!isObject(value)) return value
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, item]): Array<[string, unknown]> => {
      const filled = fillValue(item, lookup)
      return emptySlot(item, filled) ? [] : [[key, filled]]
    }),
  )
}

/**
 * A call's body with its slots filled by `lookup`: a value that is one whole slot keeps the value's type, so `'{{id}}'`
 * stays a number, and is left out, key and all, when the slot has no value, as is an item of a list; a slot inside
 * longer text is filled as text.
 */
export const flowBody = (body: Record<string, unknown> | undefined, lookup: (path: string) => unknown) => fillValue(body ?? {}, lookup) as Record<string, unknown>

/** What a go step's URL is as the flow goes: one whole slot is its value as it is, a slot inside longer text is filled percent-encoded. */
export const goText = (go: string, lookup: (path: string) => unknown) => {
  const whole = wholePlaceholder(go)
  return whole === undefined ? fillPlaceholders(go, (path) => encodeURIComponent(textOf(lookup(path)))) : lookup(whole)
}

// Any origin tells a path of the app from one that leaves it, as a path that stays on it is the app's
const here = 'https://app.invalid'

/**
 * Where a filled URL may send the person: an `https:` URL as it is, with `mail` a `mailto:` one too, as a flow's go
 * step takes it, or a path of the app, as its path, query and hash; anything else, such as `javascript:`, `http:`,
 * `tel:` or another origin's `//host`, is refused.
 */
export const goTarget = (value: unknown, { mail = false } = {}): { url: string } | { path: string } | undefined => {
  if (typeof value !== 'string' || value === '') return
  if (value.startsWith('/')) {
    if (!URL.canParse(value, here)) return
    const url = new URL(value, here)
    // A path such as `/..//host` comes out as `//host`, which a browser goes to as another origin
    return url.origin === here && !url.pathname.startsWith('//') ? { path: `${url.pathname}${url.search}${url.hash}` } : undefined
  }
  if (!URL.canParse(value)) return
  const url = new URL(value)
  return url.protocol === 'https:' || (mail && url.protocol === 'mailto:') ? { url: url.href } : undefined
}
