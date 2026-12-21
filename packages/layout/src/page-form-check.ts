import type { ResourceModel } from '@protobase/schema'
import { goError } from '@protobase/schema/internal'
import { parseCondition } from './condition'
import { formAnswerName } from './page-form'
import { secretReadProblems } from './form-secrets'
import { askedTogether } from './form-branches'
import { formInputTypes } from './form-input-types'
import { walkOwnForm } from './items-input'
import type { LayoutNode } from './node'
import { childScope, type Scope } from './walk'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * What is wrong with a page's `Form`: it calls a function or creates records, one of the two; a function the app does
 * not have; a resource it does not have, or a body of fields it does not have, or none; an `each` that names no input
 * of the form, or comes without `create`; a `oneByOne` without `each`, an `openMade` without `create` or beside `go`; and
 * a `go` that is no address or `https:` or `mailto:` URL.
 */
export const pageFormProblems = (node: LayoutNode, scope: Scope, { models, functions }: { models: Record<string, ResourceModel>; functions?: ReadonlySet<string> }): string[] => {
  const { call, create, body, each, go, newTab, oneByOne, openMade } = node.props
  if ((call === undefined) === (create === undefined)) return ['a <Form> either calls a function (call) or creates records (create): give one of them']
  const problems: string[] = []
  // What its own inputs are named, as the elements inside it read them
  const own = childScope(node, scope).form
  if (call !== undefined) {
    if (functions && !functions.has(String(call))) problems.push(`no function "${call}"; add functions/${call}.ts`)
    if (node.props.madeWith !== undefined) problems.push('madeWith names a field of the records the form makes; it goes with create')
    if (node.props.bodiesFrom !== undefined) problems.push('bodiesFrom works out the records the form makes; it goes with create')
    if (each !== undefined) problems.push('each goes with create, one record for each item; a call sends its body once')
  }
  if (create !== undefined) {
    const target = models[String(create)]
    if (!target) problems.push(`create: unknown resource "${create}"`)
    else if (isObject(body)) {
      problems.push(...Object.keys(body).filter((field) => !Object.hasOwn(target.fields, field)).map((field) => `body: "${field}" is no field of ${target.name}`))
      // The API sets a read-only field and the tenant itself, and refuses either in a create's body
      problems.push(...Object.keys(body).filter((field) => target.fields[field]?.readOnly || field === target.tenant).map((field) => `body: "${field}" is ${field === target.tenant ? 'the tenant' : 'read-only'} on ${target.name}, which the API sets itself`))
    }
    const from = node.props.bodiesFrom
    if (body === undefined && from === undefined) problems.push('create takes a body: the fields of the records it makes')
    if (body !== undefined && from !== undefined) problems.push('body and bodiesFrom both say what the records hold; keep one')
    if (from !== undefined && each === undefined) problems.push('bodiesFrom works out a record for each item; name the input with each')
    if (functions && typeof from === 'string' && !functions.has(from)) problems.push(`bodiesFrom: no function "${from}"; add functions/${from}.ts`)
    if (each !== undefined && !own?.inputs.has(String(each))) problems.push(`each: "${each}" names no input of the form`)
    const madeWith = node.props.madeWith
    if (target && typeof madeWith === 'string' && target.fields[madeWith]?.type !== 'relation') problems.push(`madeWith: "${madeWith}" is no relation field of ${target.name}`)
  }
  if (functions && typeof node.props.validate === 'string' && !functions.has(node.props.validate)) problems.push(`validate: no function "${node.props.validate}"; add functions/${node.props.validate}.ts`)
  if (oneByOne === true && each === undefined) problems.push('oneByOne makes the records of each item one after another; name the input with each')
  if (openMade === true && create === undefined) problems.push('openMade opens the records the form made; it goes with create')
  if (openMade === true && go !== undefined) problems.push('openMade and go both say where the form goes once sent; keep one')
  // One that stays for the next entry neither goes anywhere nor shows what it was answered
  if (node.props.again === true) {
    const answered = node.children.some((child) => typeof child === 'object' && child !== null && !Array.isArray(child) && (child as LayoutNode).type === 'Answered')
    if (go !== undefined || openMade === true || answered) problems.push('again stays for the next entry, so it takes no go, openMade or <Answered>')
  }
  // One that closes back to its Open goes back to it, so it neither goes elsewhere nor shows an answer, nor stays
  if (typeof node.props.closes === 'string') {
    const answered = node.children.some((child) => typeof child === 'object' && child !== null && !Array.isArray(child) && (child as LayoutNode).type === 'Answered')
    if (go !== undefined || openMade === true || answered || node.props.again === true) problems.push('closes goes back to its Open once sent, so it takes no go, openMade, again or <Answered>')
  }
  if (go !== undefined) {
    const error = goError(go, newTab)
    if (error) problems.push(`go: ${error}`)
  }
  problems.push(...secretReadProblems(node, "the form's body and a <FunctionCall>'s body"))
  if (own?.inputs.has(formAnswerName(node))) problems.push(`its answer "${formAnswerName(node)}" takes the name of an input; name it apart with answer`)
  problems.push(...togetherProblems(node))
  return problems
}

// Two of its own inputs of one name that can draw together ask for one answer twice, as a dialog refuses; `ChoiceButton`s
// are each a choice of the one answer
const togetherProblems = (node: LayoutNode) => {
  const own = new Set<LayoutNode>()
  walkOwnForm(node, (child) => void own.add(child))
  const together = askedTogether(node, (child) => (own.has(child) && formInputTypes.has(child.type) && child.type !== 'ChoiceButton' && typeof child.props.name === 'string' ? child.props.name : undefined))
  return together.map((name) => `two inputs are named "${name}" where both can show; @form.${name} reads one, so ask for it once, or in different branches of a <Show> or <Switch>`)
}
