/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import type { ViewModel } from '@protobase/schema'
import { createPageFindings, createPageProblems, servedCreatePage } from './check-create-page'
import { Connect, CreateCount, Created, CreatePage, FieldInput, FileInput, Section, Step, Steps } from './create-page'
import { defaultCreatePage } from './default-create-page'
import { Show } from './blocks'
import { Text } from './elements'
import { FunctionData } from './form-inputs'
import { tree } from './named-tree'
import { expandTrees, treeRegistry } from './expand-trees'
import { structureProblems } from './check-structure'
import { field, model } from './testing/models'
import type { CallerAccess } from './prune-page'

// A machine's create form, as a virtual machine manager asks for one: a template or an installer, a host, the OS type
// that picks the hardware's defaults, and a password the server makes up.
const models = {
  hosts: model('hosts', [field('id', 'uuid', { readOnly: true }), field('name', 'text')]),
  machines: model(
    'machines',
    [
      field('id', 'uuid', { readOnly: true }),
      field('name', 'text'),
      field('host', 'relation', { relation: { resource: 'hosts', columns: ['host_id'] } }),
      field('os_type', 'enum', { enumValues: ['linux', 'windows'] }),
      field('vcpus', 'integer'),
      field('unattended', 'boolean'),
      field('password', 'text', { nullable: true, sensitive: true }),
      field('created_at', 'timestamp', { readOnly: true }),
      field('organization_id', 'integer'),
    ],
    { tenant: 'organization_id' },
  ),
}
const view = { resource: 'machines', fields: {}, layout: [{ kind: 'section', title: 'The machine', fields: ['name', 'host'] }], actions: [] } as unknown as ViewModel
const titles = { details: 'Details', otherFields: 'Other fields' }
const input = { models, actions: () => new Set<string>(), functions: new Set(['machine_defaults', 'read_import', 'install_url']) }

const machineForm = (
  <CreatePage defaults="machine_defaults" defaultsQuery={{ os_type: '{{@form.os_type}}' }}>
    <Steps>
      <Step name="machine" label="The machine">
        <Section title="The machine">
          <FieldInput source="name" />
          <FieldInput source="host" />
          <FieldInput source="os_type" />
        </Section>
      </Step>
      <Step name="windows" label="Windows">
        <Show when="@form.os_type = 'windows'" fallback="Nothing to set for Linux">
          <FieldInput source="unattended" label="Hands-off install" />
        </Show>
      </Step>
      <Step name="access" label="Access">
        <FieldInput source="password" help="Made at random for you" />
        <FileInput name="import" function="read_import" label="From a file">
          <Text>{'{{rows}} rows'}</Text>
        </FileInput>
      </Step>
    </Steps>
  </CreatePage>
)

describe('createPageProblems', () => {
  it('takes a create form of steps, sections, fields, conditions over @form and inputs from elsewhere', () => {
    expect(createPageProblems(machineForm)).toEqual([])
    expect(createPageFindings(machineForm, view, input)).toEqual({ problems: [], warnings: [] })
  })

  it('needs a CreatePage root, steps placed as the address takes them, and each field asked once', () => {
    expect(createPageProblems(<Section title="x" />)).toEqual(['the root element is <Section>, it must be <CreatePage>'])
    const twice = (
      <CreatePage>
        <FieldInput source="name" />
        <FieldInput source="name" />
        <Step name="Bad Name" label="x">
          <Text>a</Text>
        </Step>
        <Steps>
          <Text>loose</Text>
        </Steps>
      </CreatePage>
    )
    expect(createPageProblems(twice)).toEqual(
      expect.arrayContaining([
        '<CreatePage> › <Step name="Bad Name">: <Step> only sits directly in a <Steps>',
        '<CreatePage> › <Steps>: holds only <Step> elements',
        '<CreatePage> › <Steps>: holds no <Step>',
        'two <FieldInput>s ask for "name" where both can show; @form.name reads one, so ask for it once, or in different branches of a <Show> or <Switch>',
      ]),
    )
  })

  it('keeps its blocks out of pages and dialogs, and a FieldInput out of all but a record page', () => {
    const page = { type: 'Page', props: { title: 'Home' }, children: [<FieldInput source="name" />, <Steps />, <Connect name="code" function="install_url" label="Connect" />] }
    expect(structureProblems(page)).toEqual(
      expect.arrayContaining([
        '<Page> › <FieldInput source="name">: <FieldInput> sits only in a create page or a record page\'s blocks, which have a record\'s form',
        "<Page> › <Steps>: <Steps> sits only in a create page: write it in view('<resource>').createPage(<CreatePage>...</CreatePage>)",
        `<Page> › <Connect name="code">: <Connect> sits in a create page, a dialog, a page's <Form> or a record page's blocks, whose form or record keeps what the site answers`,
      ]),
    )
    expect(structureProblems(<FieldInput source="name" />, { stack: [], root: 'machines' })).toEqual([])
  })

  it("takes a Connect in a record page's blocks and a page's form, its name no word of the record's address there", () => {
    expect(structureProblems(<Connect name="code_host" function="install_url" label="Connect" />, { stack: [], root: 'machines' })).toEqual([])
    const form = { type: 'Page', props: { title: 'Home' }, children: [{ type: 'Form', props: { submit: 'Link', call: 'link_host' }, children: [<Connect name="code_host" function="install_url" label="Connect" />] }] }
    expect(structureProblems(form)).toEqual([])
    expect(structureProblems(<Connect name="tab" function="install_url" label="Connect" />, { stack: [], root: 'machines' })).toEqual([`<Connect name="tab">: "name" "tab" is a word of the record's own address; name another, such as branch, as it marks the record's address the site returns to`])
  })
})

describe('createPageFindings', () => {
  it('names a slot of its defaults query that is no field the form asks for', () => {
    const form = (
      <CreatePage defaults="machine_defaults" defaultsQuery={{ os_type: '{{@form.os_tpye}}' }}>
        <FieldInput source="os_type" />
      </CreatePage>
    )
    expect(createPageFindings(form, view, input).problems.join('\n')).toMatch(/defaultsQuery: .*os_tpye/)
  })

  it('names a field a new record cannot take, a function that is not there and a condition over no field of the form', () => {
    const form = (
      <CreatePage defaults="nope">
        <FieldInput source="created_at" />
        <FieldInput source="organization_id" />
        <FieldInput source="colour" />
        <Show when="@form.vcpus > 2">
          <Text>Big</Text>
        </Show>
      </CreatePage>
    )
    expect(createPageFindings(form, view, input).problems).toEqual([
      '<CreatePage> › <FieldInput source="created_at">: a new machines record takes no "created_at": it is read-only, its tenant, left off the create form, or JSON without a field type',
      '<CreatePage> › <FieldInput source="organization_id">: a new machines record takes no "organization_id": it is read-only, its tenant, left off the create form, or JSON without a field type',
      '<CreatePage> › <FieldInput source="colour">: "colour" is no field of machines',
      '<CreatePage>: defaults: no function "nope"; add functions/nope.ts',
      `<CreatePage> › <Show>: "when": "@form.vcpus": no input of the form is named "vcpus"`,
    ])
  })

  it('refuses a connection named as a field, whose mark would go into the address beside its value', () => {
    const form = (
      <CreatePage>
        <Connect name="host" function="install_url" label="Connect" />
      </CreatePage>
    )
    expect(createPageFindings(form, view, input).problems).toEqual([`<CreatePage> › <Connect name="host">: "host" is a field of machines; name the connection apart from the fields, as its mark goes into the address beside theirs`])
  })

  it('offers an enum or a boolean side by side, and refuses that control on a field of another type', () => {
    const form = (
      <CreatePage>
        <FieldInput source="os_type" control="segmented" />
        <FieldInput source="unattended" control="segmented" />
        <FieldInput source="name" control="segmented" />
      </CreatePage>
    )
    expect(createPageFindings(form, view, input).problems).toEqual(['<CreatePage> › <FieldInput source="name">: control segmented offers an enum\'s values or a boolean, and this field is text'])
    expect(createPageProblems(<CreatePage><FieldInput source="os_type" control={'radio' as never} /></CreatePage>)[0]).toContain('"control" must be')
  })

  it('asks for a field in two branches that never show together, and refuses it twice where both can show', () => {
    const branches = (
      <CreatePage>
        <Show when="@form.os_type = 'windows'" fallback={<FieldInput source="vcpus" help="Two for Linux" />}>
          <FieldInput source="vcpus" help="Four for Windows" />
        </Show>
      </CreatePage>
    )
    expect(createPageProblems(branches)).toEqual([])
    const together = (
      <CreatePage>
        <FieldInput source="name" />
        <Show when="@form.os_type = 'windows'">
          <FieldInput source="name" />
        </Show>
      </CreatePage>
    )
    expect(createPageProblems(together)[0]).toContain('two <FieldInput>s ask for "name" where both can show')
  })

  it('requires a field always, or while a condition over the form holds, and checks that condition', () => {
    const form = (
      <CreatePage>
        <FieldInput source="os_type" />
        <FieldInput source="name" required />
        <FieldInput source="vcpus" required="@form.os_type = 'windows'" />
        <FieldInput source="host" required="@form.os_typ = 'windows'" />
      </CreatePage>
    )
    expect(createPageFindings(form, view, input).problems).toEqual([expect.stringContaining('<FieldInput source="host">: required: ')])
    expect(createPageFindings(form, view, input).problems[0]).toContain('os_typ')
  })

  it('takes a field that empties others when it changes, and one disabled by a condition, and refuses what they name wrong', () => {
    const form = (
      <CreatePage clearHidden>
        <FieldInput source="os_type" clears={['vcpus']} />
        <FieldInput source="vcpus" clears={['unattended', 'vcpus']} disabled="@form.os_type = 'windows'" />
        <FieldInput source="name" disabled="@form.os_typ = 'windows'" />
      </CreatePage>
    )
    expect(createPageFindings(form, view, input).problems).toEqual([
      '<CreatePage> › <FieldInput source="vcpus">: clears "unattended", which no <FieldInput> asks for',
      '<CreatePage> › <FieldInput source="vcpus">: clears its own field, which the person just gave',
      expect.stringContaining('<FieldInput source="name">: disabled: '),
    ])
  })

  it('asks the defaults for a new value only where it has defaults, and types only a text plain', () => {
    const without = (
      <CreatePage>
        <FieldInput source="password" regenerate="New password" plain />
        <FieldInput source="vcpus" plain />
      </CreatePage>
    )
    expect(createPageFindings(without, view, input).problems).toEqual([
      '<CreatePage> › <FieldInput source="password">: regenerate asks the form\'s defaults for a new value; name the function that makes it with the CreatePage\'s defaults',
      '<CreatePage> › <FieldInput source="vcpus">: plain types a text, and this field is integer',
    ])
    const made = (
      <CreatePage defaults="machine_defaults" defaultsSeed="seed">
        <FieldInput source="password" regenerate="New password" plain />
      </CreatePage>
    )
    expect(createPageFindings(made, view, input).problems).toEqual([])
  })

  it('makes several machines at once, numbering the names, and shows the password once they are made', () => {
    const form = (
      <CreatePage>
        <FieldInput source="name" />
        <FieldInput source="password" />
        <CreateCount name="count" label="How many" max={20} numbered={['name']} />
        <Show when="@form.count > 1">
          <Text>Each name ends in its number</Text>
        </Show>
        <Created title="Created">
          <Text>{'Sign in with {{@form.password}}'}</Text>
        </Created>
      </CreatePage>
    )
    expect(createPageProblems(form)).toEqual([])
    expect(createPageFindings(form, view, input).problems).toEqual([])
  })

  it('refuses a count named as a field, out of range or numbering what it may not, and a Created that is not the form’s own part', () => {
    const counted = (count: ReturnType<typeof CreateCount>) => (
      <CreatePage>
        <FieldInput source="name" />
        <FieldInput source="vcpus" />
        {count}
      </CreatePage>
    )
    expect(createPageFindings(counted(<CreateCount name="host" label="How many" max={5} />), view, input).problems).toEqual([`<CreatePage> › <CreateCount name="host">: "host" is a field of machines; name how many apart from the fields`])
    expect(createPageFindings(counted(<CreateCount name="count" label="How many" max={500} />), view, input).problems).toEqual([`<CreatePage> › <CreateCount name="count">: max is from 2 to 100, the most one form makes at once`])
    expect(createPageFindings(counted(<CreateCount name="count" label="How many" max={5} numbered={['host', 'vcpus']} />), view, input).problems).toEqual([
      `<CreatePage> › <CreateCount name="count">: numbered names "host", which no <FieldInput> asks for`,
      `<CreatePage> › <CreateCount name="count">: numbered names "vcpus", which is no text field to end in a number`,
    ])
    const nested = (
      <CreatePage>
        <Section title="Done">
          <Created />
        </Section>
      </CreatePage>
    )
    expect(createPageProblems(nested)).toEqual([`<CreatePage> › <Section> › <Created>: <Created> sits directly in <CreatePage>, as the page it shows once the records are made`])
  })

  it('reads a function’s answer as @data, in the FunctionData and the file it names', () => {
    const form = (
      <CreatePage>
        <FieldInput source="host" />
        <FunctionData name="networks" function="install_url" query={{ host: '{{@form.host}}' }}>
          <Text>{'{{@data.networks.count}} networks'}</Text>
        </FunctionData>
      </CreatePage>
    )
    expect(createPageProblems(form)).toEqual([])
    expect(createPageFindings(form, view, input).problems).toEqual([])
  })
})

describe('defaultCreatePage', () => {
  it("is the view's sections of the fields a new record takes, with the rest in a last section", () => {
    expect(defaultCreatePage(models.machines, view, titles, { defaults: 'machine_defaults' })).toEqual(
      <CreatePage defaults="machine_defaults">
        <Section title="The machine">
          <FieldInput source="name" />
          <FieldInput source="host" />
        </Section>
        <Section title="Other fields">
          <FieldInput source="os_type" />
          <FieldInput source="vcpus" />
          <FieldInput source="unattended" />
          <FieldInput source="password" />
        </Section>
      </CreatePage>,
    )
  })
})

describe('servedCreatePage', () => {
  const access = (fields: string[], extra: Partial<CallerAccess> = {}): CallerAccess => ({
    models: { ...models, machines: { ...models.machines, fields: Object.fromEntries(Object.entries(models.machines.fields).map(([name, entry]) => [name, { ...entry, readOnly: entry.readOnly || !fields.includes(name) }])) } },
    permissions: { machines: { create: true, update: true }, hosts: { create: false, update: false } },
    actions: () => new Set(),
    functions: (name) => name !== 'read_import',
    ...extra,
  })

  it('gives a view without a tree, or an empty CreatePage, the default form of the fields the caller may set', () => {
    const served = servedCreatePage(undefined, view, access(['name', 'os_type']), titles)
    expect(served).toEqual(
      <CreatePage>
        <Section title="The machine">
          <FieldInput source="name" />
        </Section>
        <Section title="Other fields">
          <FieldInput source="os_type" />
        </Section>
      </CreatePage>,
    )
    expect(servedCreatePage(<CreatePage defaults="machine_defaults" />, view, access(['name']), titles)?.props).toEqual({ defaults: 'machine_defaults' })
  })

  it("leaves out what the caller may not create, what reads it, and the inputs and defaults of functions they cannot call", () => {
    const served = servedCreatePage(machineForm, view, access(['name', 'host', 'password'], { functions: (name) => name === 'install_url' }), titles)
    expect(served).toEqual(
      <CreatePage>
        <Steps>
          <Step name="machine" label="The machine">
            <Section title="The machine">
              <FieldInput source="name" />
              <FieldInput source="host" />
            </Section>
          </Step>
          <Step name="access" label="Access">
            <FieldInput source="password" help="Made at random for you" />
          </Step>
        </Steps>
      </CreatePage>,
    )
  })

  it('gives nothing to a caller who cannot create the records', () => {
    expect(servedCreatePage(machineForm, view, access(['name'], { permissions: { machines: { create: false, update: true } } }), titles)).toBeUndefined()
  })
})

describe('named trees in a create form', () => {
  it("fit a tree that needs a form, whose conditions read the create form's fields", () => {
    const WindowsOnly = tree('WindowsOnly', { needs: 'form', props: { children: 'elements' } }, ({ props }) => <Show when="@form.os_type = 'windows'">{props.children}</Show>)
    const form = (
      <CreatePage>
        <FieldInput source="os_type" />
        <WindowsOnly>
          <FieldInput source="unattended" />
        </WindowsOnly>
      </CreatePage>
    )
    const expanded = expandTrees(form, { models, trees: treeRegistry([form]) })
    expect(expanded.problems).toEqual([])
    expect(createPageProblems(expanded.tree)).toEqual([])
    expect(createPageFindings(expanded.tree, view, input).problems).toEqual([])
  })

  it("refuses a FileInput's props for a page's Form, which a create page does not draw by", () => {
    const page = (props: Record<string, unknown>) => CreatePage({ children: FileInput({ name: 'sheet', function: 'read-sheet', label: 'Sheet', ...props }) })
    expect(createPageProblems(page({}))).toEqual([])
    expect(createPageProblems(page({ failure: 'line', keepsPreview: false, readingText: 'Reading the sheet' }))).toEqual(['failure', 'keepsPreview', 'readingText'].map((name) => `<CreatePage> › <FileInput name="sheet">: ${name} is for a <FileInput> in a page's <Form>, which a create page does not draw by; leave it out`))
  })
})

