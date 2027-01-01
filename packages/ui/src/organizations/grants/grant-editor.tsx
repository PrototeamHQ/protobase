import { ChevronDown, ChevronRight, Plus, Search, ShieldCheck } from 'lucide-react'
import { useId, useState } from 'react'
import type { GrantKey, GrantNode, GrantSummary } from '@protobase/client'
import { appPath } from '@protobase/schema'
import { SectionError } from '../../account/account-section'
import { Link } from '../../app/router'
import { Button } from '../../primitives/button'
import { Choices } from '../../primitives/choices'
import { Input } from '../../primitives/input'
import { ResponsiveDialog } from '../../primitives/responsive-dialog'
import { Spinner } from '../../primitives/spinner'
import { text } from '../messages'
import { Actions } from './actions'
import { belowLabel, titleOf, type Branch } from './tree'
import { useBranch, type Editor, type Level } from './use-branch'

const Disclosure = ({ open, toggle, label }: { open: boolean; toggle: () => void; label: string }) => {
  const Icon = open ? ChevronDown : ChevronRight
  return (
    <Button size="sm" variant="ghost" className="-ml-1 h-auto min-h-7 shrink px-1 text-left" aria-expanded={open} onClick={toggle}>
      <Icon className="size-4 shrink-0" aria-hidden />{label}
    </Button>
  )
}

const More = ({ query }: { query: ReturnType<typeof useBranch> }) => {
  if (query.isError) return <SectionError message={text('grantsFailed')} />
  if (query.isPending) return <Spinner />
  return query.hasNextPage && (
    <Button variant="ghost" size="sm" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>{text('moreGrants')}</Button>
  )
}

const RecordName = ({ branch, node }: { branch: Branch; node: GrantNode }) => {
  const title = titleOf(branch, node)
  return node.record && branch.model ? (
    <Link className="font-medium text-primary-text underline decoration-border-strong underline-offset-4 hover:decoration-current" to={appPath({ kind: 'record', resource: branch.name, key: node.key })}>{title}</Link>
  ) : <span className="font-medium">{title}</span>
}

const RecordRow = ({ level, node, picking }: { level: Level; node: GrantNode; picking?: boolean }) => {
  const [open, setOpen] = useState(false)
  const { editor, parent, branch } = level
  const path = [...parent, branch.name, node.key]
  const title = titleOf(branch, node)
  return (
    <li className="flex min-w-0 flex-col gap-1 py-2 [overflow-wrap:anywhere]">
      <RecordName branch={branch} node={node} />
      <Actions level={level} node={node} picking={picking} />
      {branch.children.length > 0 && (
        picking ? (
          branch.children.map((child) => <Choose key={child.name} level={{ editor, parent: path, branch: child }} title={title} />)
        ) : (
          <div>
            <Disclosure label={belowLabel(branch, node)} open={open} toggle={() => setOpen(!open)} />
            {open && <GrantEditor editor={editor} parent={path} branches={branch.children} title={title} />}
          </div>
        )
      )}
    </li>
  )
}

// The same rows in the picker and in the tree. Each check changes just its own selector.
const Picker = ({ level }: { level: Level }) => {
  const [scope, setScope] = useState<'selected' | 'all'>('selected')
  const [search, setSearch] = useState('')
  const id = useId()
  const { plural } = level.branch
  const selected = scope === 'selected'
  const query = useBranch(level, selected ? search : '')
  const nodes = query.nodes.filter(({ key }) => selected ? key !== '*' : key === '*')
  const label = text('searchRecords', { plural })
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">{text('separateGrants')}</p>
      <Choices name={id} look="radio" label={plural} value={scope} onChange={setScope}
        options={[{ value: 'selected', label: text('selectedRecords', { plural }) }, { value: 'all', label: text('allRecords', { plural }) }]} />
      {selected && <Input type="search" leading={<Search className="size-4" />} placeholder={label} aria-label={label} value={search} onChange={(event) => setSearch(event.target.value)} />}
      {selected ? (
        <ul className="divide-y">{nodes.map((node) => <RecordRow key={JSON.stringify(node.key)} level={level} node={node} picking />)}</ul>
      ) : nodes[0] && (
        <>
          <Actions level={level} node={nodes[0]} picking />
          {level.branch.children.map((branch) => (
            <Choose key={branch.name} title={text('allRecords', { plural })} level={{ editor: level.editor, parent: [...level.parent, level.branch.name, '*'], branch }} />
          ))}
        </>
      )}
      {!nodes.length && query.isSuccess && !query.hasNextPage && <p>{text('noRecords')}</p>}
      {(selected || query.isPending || query.isError) && <More query={query} />}
    </div>
  )
}

const Choose = ({ level, title }: { level: Level; title?: string }) => {
  const [open, setOpen] = useState(false)
  const label = text('chooseRecords', { plural: level.branch.plural })
  const close = () => setOpen(false)
  return (
    <div>
      <Button size="sm" variant="ghost" className="-ml-1 h-auto min-h-7 px-1 text-left text-primary-text" onClick={() => setOpen(true)}>
        <Plus className="size-4 shrink-0" aria-hidden />{label}
      </Button>
      <ResponsiveDialog open={open} title={label} description={[level.editor.name, title].filter(Boolean).join(' · ')} onClose={close}
        actions={<Button variant="primary" onClick={close}>{text('close')}</Button>}>
        <Picker level={level} />
      </ResponsiveDialog>
    </div>
  )
}

const Held = ({ level, title }: { level: Level; title?: string }) => {
  const query = useBranch(level)
  return (
    <div className="min-w-0 border-l pl-3">
      <ul className="divide-y">
        {query.nodes.map((node) => <RecordRow key={JSON.stringify(node.key)} level={level} node={node} />)}
      </ul>
      <More query={query} />
      <Choose level={level} title={title} />
    </div>
  )
}

/** Start at a member's roots or at the child branches of a given record path. */
export const GrantEditor = ({ editor, parent, branches, title }: { editor: Editor; parent: GrantKey[]; branches: Branch[]; title?: string }) => (
  <div className="ml-1.5 mt-1 flex flex-col gap-2">
    {branches.map((branch) => <Held key={branch.name} level={{ editor, parent, branch }} title={title} />)}
  </div>
)

export const MemberGrants = ({ editor, branches, summary }: { editor: Editor; branches: Branch[]; summary: GrantSummary }) => {
  const [open, setOpen] = useState(false)
  if (summary.full) return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <ShieldCheck className="size-4" aria-hidden />{text('fullAccess')}
    </span>
  )
  const label = summary.wildcards
    ? text('wildcardCount', { count: summary.records, places: summary.wildcards })
    : text('recordCount', { count: summary.records })
  return (
    <div>
      <Disclosure open={open} toggle={() => setOpen(!open)} label={label} />
      {open && <GrantEditor editor={editor} parent={[]} branches={branches} />}
    </div>
  )
}
