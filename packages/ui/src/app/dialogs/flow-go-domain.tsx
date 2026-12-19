/** @jsxImportSource @protobase/layout */
import { Dialog, Errors, Input, compileReadPlan, dialog, type DialogModel } from '@protobase/layout'
import type { ActionModel, ResourceModel } from '@protobase/schema'

// Flows of invoices for the stories, as an app without a UI plugin writes them: a payout whose call refuses a wrong PIN
// with a plain 422 and then goes to the company it names, and flows that go where a call's answer says.

const pinTree = dialog(
  'confirm_pin',
  <Dialog title="Confirm with your PIN" description="Paying out needs your support PIN.">
    <Input name="pin" label="PIN" required />
    <Errors />
  </Dialog>,
).toModel().tree

/** The PIN dialog as `/meta` serves it on invoices, with its read plan. */
export const goDialogs = (models: Record<string, ResourceModel>): DialogModel[] => [{ name: 'confirm_pin', resource: 'invoices', tree: pinTree, reads: compileReadPlan(pinTree, { models, root: 'invoices' }).plan }]

/** The flows of invoices that go where a call's answer says. */
export const goFlows: ActionModel[] = [
  // The PIN dialog, whose call refuses a wrong PIN under its input, then goes to the company the payout names
  { name: 'pay_out', label: 'Pay out', bulk: false, run: { kind: 'flow', steps: [{ dialog: 'confirm_pin' }, { call: 'pay-out', name: 'payout', body: { id: '{{id}}', pin: '{{@form.pin}}' } }, { go: { kind: 'record', resource: 'companies', key: '{{@data.payout.company_id}}' } }] } },
  // A sign-in link the call answers, opened in a new tab
  { name: 'open_portal', label: 'Open portal', bulk: false, run: { kind: 'flow', steps: [{ call: 'portal-link', name: 'portal', body: { id: '{{id}}' } }, { go: '{{@data.portal.url}}', newTab: true }] } },
  // A path of the app the call answers, which the router follows
  { name: 'open_order', label: 'Open its order', bulk: false, run: { kind: 'flow', steps: [{ call: 'order-path', name: 'order', body: { id: '{{id}}' } }, { go: '{{@data.order.path}}' }] } },
  // A place the call answers that is no https: URL nor a path of the app
  { name: 'open_script', label: 'Open script', bulk: false, run: { kind: 'flow', steps: [{ call: 'script-link', name: 'script', body: { id: '{{id}}' } }, { go: '{{@data.script.url}}' }] } },
]
