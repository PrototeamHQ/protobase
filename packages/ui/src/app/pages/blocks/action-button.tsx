import { useAskAnchor } from '../ask-anchor'
import { runningProps, useActionLook } from '../action-look'
import { useState } from 'react'
import { distinctReasons, heldDisables, scopeValue } from '@protobase/layout'
import type { DrawnActionProps } from './drawn-action'
import { valueText } from '@protobase/schema/internal'
import { useValueScope } from '../../dialogs/form-scope'
import { useReaderLookup } from '../reader-lookup'
import type { ActionModel } from '@protobase/schema'
import { Button, buttonClass } from '../../../primitives/button'
import { menuItemClass } from '../../../primitives/menu-item'
import { RouteLink } from '../../../primitives/route-link'
import { cn } from '../../../lib/cn'
import { useAppAddress } from '../../use-app-address'
import { actionLink } from '../action-link'
import { ActionPrompt, asksFirst } from '../action-prompt'
import type { FlowAnswers } from '../../dialogs/flow-steps'
import { useLayoutRecord } from '../record-scope'
import { useActionRan } from '../action-ran'
import { useRunAction } from '../use-run-action'
import { inMenu, MenuItemsProvider, useMenuItems } from './menu-items'
import { ItemLogo } from '../../../primitives/item-logo'
import { BlockedAction } from './blocked-action'
import { filledWording } from '../action-wording'

/**
 * A button for a named action of `resource`'s view, by default of the record around it, on that record, asking first
 * when the action has `confirm` or `inputs`; nothing when the view has no such action for the user, or none for the
 * record. It is drawn as the action's `variant` unless the block names its own. `about` names the record in the
 * button's accessible name after its label, as "Mark clear: <title>", where the same button repeats for several records.
 * A link action that can be followed is a real link looking as the button does, which the browser can preview, copy or
 * open in a new tab; a disabled one stays a disabled button with its reason. Its dialog's title is `title`, and the line
 * under it `intro`, their slots filled from the record around it, and `inputs` words its inputs. Where a condition of
 * `disable` holds on the record, it shows disabled with its reasons, and opens a dialog that says why, offering the
 * actions they name. `onRun` hears the label it shows once the action succeeded.
 */
export const ActionButton = ({ name, resource, logo, logoTint, label, variant, title, disable, intro, inputs, submitDisabled, submit, initialFocus, className, about, onRun }: DrawnActionProps & { className?: string; about?: string; onRun?: (label: string) => void }) => {
  // One that asks in its place, as part of the page (`ask="inline"`)
  const inlineAsk = useAskAnchor()?.inline === true
  const scope = useLayoutRecord()
  // The state its disable conditions name, such as `@action.merge.running`, draws it again as it changes
  const values = useValueScope(disable)
  // A disable condition's @user and @session paths read the person reading
  const readerLookup = useReaderLookup()
  const heard = useActionRan()
  const menu = useMenuItems()
  const app = useAppAddress()
  const look = useActionLook()
  const action = useRunAction(resource ?? scope?.model.name ?? '', name, resource === undefined || resource === scope?.model.name ? scope : undefined, (ran) => {
    heard?.(ran, resource === undefined || resource === scope?.model.name ? scope : undefined)
    onRun?.(label ?? ran.label)
  })
  // The action it asks for, kept while its dialog is open: a flow's own leading call may hide its button
  const [asking, setAsking] = useState<ActionModel>()
  // What a flow's calls before its dialog answered, which its later steps read
  const [led, setLed] = useState<FlowAnswers>()
  const shownAction = action.action ?? asking
  if (!shownAction) return null
  const text = label ?? shownAction.label
  // The block's own variant wins over the action's
  const shown = variant ?? shownAction.variant ?? 'secondary'
  // A flow's leading calls run first; it opens its dialog only once they succeeded, going on from what they answered
  const ask = (started: ActionModel, answers: FlowAnswers | undefined) => {
    if (!answers) return
    setLed(answers)
    setAsking(started)
  }
  const wording = filledWording({ title, intro, inputs, submitDisabled, submit, initialFocus }, (path) => valueText(scopeValue(values, path)))
  const held = action.action ? heldDisables(disable, action.record, (path) => readerLookup(path, (other) => scopeValue(values, other))) : []
  if (held.length > 0) {
    const offers = [...new Set(held.flatMap((entry) => entry.offer ?? []))].map((offer) => <ActionButton key={offer} name={offer} {...(resource !== undefined && { resource })} variant="primary" />)
    return <BlockedAction label={text} variant={shown} wording={wording} reasons={distinctReasons(held)} looksEnabled={held.every((entry) => entry.looksEnabled === true)} {...(wording.title !== undefined && { title: wording.title })} offers={offers} {...(className !== undefined && { className })} {...(about !== undefined && { about })} />
  }
  const labelClass = shown === 'danger' ? 'block font-medium text-danger-text' : 'block font-medium'
  const start = (started: ActionModel) => (asksFirst(started) ? void action.lead().then((answers) => ask(started, answers)) : void action.run())
  const run = action.action?.run
  if (run?.kind === 'link' && !action.blocked) {
    const to = actionLink(run, action.record, app, action.action?.reload === true)
    const name = about === undefined ? undefined : `${text}: ${about}`
    if (menu) return inMenu(menu, <RouteLink to={to} role="menuitem" className={menuItemClass}><ItemLogo src={logo} tint={logoTint} /><span className={labelClass}>{text}</span></RouteLink>)
    return <RouteLink to={to} className={cn(buttonClass({ size: look.size, variant: shown }), className)} aria-label={name}><ItemLogo src={logo} tint={logoTint} />{text}</RouteLink>
  }
  // One that asks in its place gives way to its question while it asks
  const inPlace = asking !== undefined && inlineAsk
  return (
    <>
      {action.action &&
        !inPlace &&
        (menu ? (
          // In a menu, an item of its list; the button stays here, so its dialog stays open after the menu closes
          inMenu(
            menu,
            <button type="button" role="menuitem" className={menuItemClass} disabled={Boolean(action.blocked) || action.running} title={action.blocked} onClick={() => start(action.action!)}>
              <ItemLogo src={logo} tint={logoTint} />
              <span className="min-w-0">
                <span className={labelClass}>{text}</span>
                {action.blocked && <span className="block text-xs text-muted-foreground">{action.blocked}</span>}
              </span>
            </button>,
          )
        ) : (
          <Button size={look.size} variant={shown} className={className} {...runningProps(look, action.running)} {...(action.blocked && { disabled: true })} title={action.blocked} aria-label={about === undefined ? undefined : `${text}: ${about}`} onClick={() => start(action.action!)}>
            <ItemLogo src={logo} tint={logoTint} />
            {text}
          </Button>
        ))}
      {asking && (
        // What its dialog holds is no item of the menu it opened from
        <MenuItemsProvider value={undefined}>
          <ActionPrompt
            action={asking}
            label={text}
            {...(wording.title !== undefined && { title: wording.title })}
            wording={wording}
            danger={shown === 'danger'}
            records={action.record ? [action.record] : []}
            {...(scope && { draftKey: `${scope.model.name}:${JSON.stringify(scope.key)}:${asking.name}` })}
            {...(scope && { scope })}
            {...(led && { led })}
            onCancel={() => setAsking(undefined)}
            onConfirm={() => {
              setAsking(undefined)
              void action.run()
            }}
            onSubmit={async (values) => {
              await action.submit(values)
              setAsking(undefined)
            }}
            onFlow={(calls, answers, last) => action.submitFlow(asking, calls, answers, last)}
            onDone={() => setAsking(undefined)}
          />
        </MenuItemsProvider>
      )}
    </>
  )
}

