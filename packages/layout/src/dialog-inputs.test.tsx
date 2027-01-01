/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { dialogFindings, pruneDialog } from './check-dialog'
import { Dialog, dialog, dialogProblems } from './dialog'
import { Checklist, Input, Segmented, Select, TypedConfirm, formChoices, formNames } from './form-inputs'
import { renderText } from './text/render-text'
import { models } from './testing/models'

const input = { models, actions: () => new Set<string>(), functions: new Set(['app-users']) }
const access = (functions: (name: string) => boolean) => ({ models, permissions: {}, actions: () => new Set<string>(), functions })

// Deleting an invoice for good: type its number, tick what it takes with it, and choose who is told
const remove = dialog(
  'remove_invoice',
  <Dialog title="Delete invoice">
    <TypedConfirm name="confirm" label="Type the invoice's number to delete it" value="{{number}}" />
    <Checklist name="checked" label="I understand" choices={['Its payments go too', 'It cannot be restored']} all />
    <Select name="told" label="Tell" choices={{ function: 'app-users', query: { invoice: '{{id}}' }, search: 'q' }} />
  </Dialog>,
).toModel()

describe('the confirm, checklist and function choice inputs', () => {
  it('are inputs of the dialog that @form reads, checked against the record its flow runs on', () => {
    expect(formNames(remove.tree).inputs).toEqual(['confirm', 'checked', 'told'])
    expect(dialogFindings(remove, 'invoices', input)).toEqual({ problems: [], warnings: [] })
  })

  it('fail on a function the app does not have, and on a value the record cannot fill', () => {
    const tree = (
      <Dialog title="x">
        <TypedConfirm name="confirm" label="Type it" value="{{numbr}}" />
        <Select name="told" label="Tell" choices={{ function: 'app-user' }} />
      </Dialog>
    )
    const problems = dialogFindings(dialog('x', tree).toModel(), 'invoices', input).problems
    expect(problems[0]).toContain('"numbr"')
    expect(problems[1]).toBe('<Dialog> › <Select name="told">: choices: no function "app-user"; add functions/app-user.ts')
  })

  it('take choices from a function only on a Select, and a checklist ticks ids', () => {
    expect(dialogProblems(<Dialog title="x"><Segmented name="s" label="S" choices={{ function: 'app-users' } as never} /></Dialog>)[0]).toContain('"choices" must be a list of choices')
    expect(dialogProblems(<Dialog title="x"><Checklist name="c" label="C" choices="{{boxes}}" defaultValue="{{ticked}}" /></Dialog>)).toEqual([])
    expect(dialogProblems(<Dialog title="x"><Checklist name="c" label="C" choices={['a']} defaultValue={[{ a: 1 }] as never} /></Dialog>)[0]).toContain('"defaultValue" must be a list of ids')
    expect(dialogProblems(<Dialog title="x">{TypedConfirm({ name: 'c', label: 'C' } as never)}</Dialog>)[0]).toContain('"value" is required')
  })

  it('accepts one choice covering the others only in a checklist', () => {
    const both = { id: 'both', name: 'Both', coversAll: true }
    const choices = [{ id: 1, name: 'First' }, both]
    const boxes = <Checklist name="c" label="Choose" choices={choices} defaultValue={['both']} />
    expect(dialogProblems(<Dialog title="x">{boxes}</Dialog>)).toEqual([])
    expect(formChoices(choices)).toEqual(choices)
    expect(renderText(boxes)).toBe('Choose\n\n- [x] Both\n- [x] First')
    expect(dialogProblems(<Dialog title="x"><Checklist name="c" label="Choose" choices={[both, { ...both, id: 'other' }]} /></Dialog>)[0]).toContain('"choices" must be')
    expect(dialogProblems(<Dialog title="x"><Select name="c" label="Choose" choices={choices} /></Dialog>)[0]).toContain('"choices" must be')
  })

  it('leave the dialog out for a caller who may not call the function its choices come from', () => {
    expect(pruneDialog(remove, 'invoices', access(() => true))).toBeDefined()
    const pruned = pruneDialog(remove, 'invoices', access(() => false))
    expect(JSON.stringify(pruned?.tree ?? null)).not.toContain('app-users')
  })

  it('read as their labels, a checklist with its boxes ticked as its default ticks them', () => {
    expect(renderText(<Checklist name="c" label="Confirm each" choices={['Tests pass', 'Docs updated']} defaultValue={['Tests pass']} />)).toBe('Confirm each\n\n- [x] Tests pass\n- [ ] Docs updated')
    expect(renderText(<TypedConfirm name="c" label="Type the name" value="shop" />)).toBe('**Type the name**')
  })

  it('take a line under each choice that says what it means, and nothing else beside its id and name', () => {
    const kinds = [{ id: 'dir', name: 'Local directory', description: 'A directory on each host' }, { id: 'netfs', name: 'NFS share' }]
    expect(dialogProblems(<Dialog title="x"><Select name="type" label="Kind" choices={kinds} /></Dialog>)).toEqual([])
    expect(dialogProblems(<Dialog title="x"><Select name="type" label="Kind" choices={[{ id: 'dir', name: 'Dir', note: 'x' }] as never} /></Dialog>)[0]).toContain('"choices" must be')
    expect(formChoices(kinds)).toEqual(kinds)
  })

  it('take false for a label, showing none, as a checklist whose boxes name it', () => {
    expect(dialogProblems(<Dialog title="x"><Checklist name="boxes" label={false} choices={['Tests pass']} required /></Dialog>)).toEqual([])
    expect(dialogProblems(<Dialog title="x"><Checklist name="boxes" label={true as never} choices={['Tests pass']} /></Dialog>)[0]).toContain('"label" must be')
  })

  it('take a dialog held while its form is not valid, its button worded by its state', () => {
    expect(dialogProblems(<Dialog title="Sign off" submitDisabled="NOT @form.valid" submit={[{ when: '@form.sending', text: 'Signing off…' }]}><Checklist name="checked" label="Each" choices={['a']} all /></Dialog>)).toEqual([])
  })

  it('take a pattern that is a regular expression, and refuse one that is not', () => {
    expect(dialogProblems(<Dialog title="x"><Input name="n" label="Name" pattern="^[a-z]+$" transform="lowercase" changed /></Dialog>)).toEqual([])
    expect(dialogProblems(<Dialog title="x"><Input name="n" label="Name" pattern="[a-" /></Dialog>)[0]).toContain('pattern is no regular expression')
  })
})
