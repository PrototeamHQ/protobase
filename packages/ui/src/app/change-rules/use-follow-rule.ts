import { scopeValue } from '@protobase/layout'
import type { FieldChangeRule } from '@protobase/schema'
import { flowBody } from '@protobase/schema/internal'
import { useClient } from '../../data/api-provider'
import { useToast } from '../../toasts'
import { text } from '../change-confirm/messages'
import { flowParts } from '../dialogs/flow-steps'
import { useFlowGo } from '../dialogs/flow-go'
import { readsEnded } from '../pages/reads-ended'
import { useRefreshPage } from '../pages/use-layout-data'

/**
 * What a change rule does once its write saved: its calls in order, their bodies filled from the record as saved, the
 * dialog's fields included, then its go step; a call that fails stops them and says so. The page reads again what
 * they may have changed, and it ends once the page has.
 */
export const useFollowRule = () => {
  const client = useClient()
  const goFlow = useFlowGo()
  const toast = useToast()
  const refreshPage = useRefreshPage()
  return async (rule: FieldChangeRule, saved: Readonly<Record<string, unknown>>) => {
    if (!rule.then || rule.then.length === 0) return
    const { lead: calls, go } = flowParts(rule.then)
    const lookup = (path: string) => scopeValue({ stack: [], root: { ...saved } }, `@root.${path}`)
    try {
      for (const step of calls) if ('call' in step) await client.invoke(step.call, { method: 'POST', body: flowBody(step.body, lookup) })
    } catch (error) {
      toast.show({ state: 'error', title: text('failed', { label: rule.label }), description: error instanceof Error ? error.message : undefined })
      return
    }
    const reads = readsEnded(refreshPage())
    if (go) goFlow(go, lookup)
    await reads
  }
}
