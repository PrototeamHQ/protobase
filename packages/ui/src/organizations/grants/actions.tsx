import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { GrantNode } from '@protobase/client'
import { SectionError } from '../../account/account-section'
import { useClient } from '../../data/api-provider'
import { Checkbox } from '../../primitives/checkbox'
import { text } from '../messages'
import { actionLabel, grantRight, inheritedLabels } from './tree'
import { grantsKey, type Level } from './use-branch'

export const Actions = ({ level, node, picking }: { level: Level; node: GrantNode; picking?: boolean }) => {
  const { editor, parent, branch } = level
  const client = useClient()
  const cache = useQueryClient()
  const change = useMutation({
    mutationFn: ({ action, checked }: { action: string; checked: boolean }) =>
      client.recordGrants.change(checked ? 'grant' : 'revoke', editor.memberId, grantRight(parent, branch.name, node.key, action)),
    onSettled: () => cache.invalidateQueries({ queryKey: grantsKey(editor.organization) }),
  })
  const actions = branch.actions
  if (!actions.length) return null
  const all = node.actions.some(({ name }) => name === '*')
  const offered = picking || all ? [...actions, '*'] : actions
  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-2 py-1">
        {offered.map((action) => {
          const held = node.actions.find(({ name }) => name === action)
          const locked = !node.allowed.includes(action)
          const label = actionLabel(branch, action)
          return (
            <label key={action} className="inline-flex items-center gap-1.5 has-[:disabled]:text-muted-foreground" title={locked ? text('cannotChangeGrant') : undefined}>
              <Checkbox checked={!!held} disabled={locked || change.isPending} label={label}
                onChange={(checked) => change.mutate({ action, checked })} />
              {label}{held?.delegable && text('delegable')}
            </label>
          )
        })}
      </div>
      {inheritedLabels(branch, node).map((label) => <p key={label} className="text-xs text-muted-foreground">{label}</p>)}
      <SectionError message={change.isError ? text('grantFailed') : undefined} />
    </div>
  )
}
