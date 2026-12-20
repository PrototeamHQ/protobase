import type { ActionInputWording, ActionProps } from '@protobase/layout'
import type { ActionInputModel, ActionModel } from '@protobase/schema'
import { fillText } from '@protobase/schema/internal'

/** How an `Action` block words its action's dialog, its slots filled: the title, the line under it and its inputs. */
export type DialogWording = { title?: string; intro?: string | false; inputs?: Record<string, ActionInputWording> }

const filledInput = (wording: ActionInputWording, value: (path: string) => string): ActionInputWording =>
  Object.fromEntries(Object.entries(wording).map(([name, shown]) => [name, fillText(shown, value)]))

/** The block's wording of its dialog, each `{{…}}` filled by `value`, such as from the record around it. */
export const filledWording = ({ title, intro, inputs }: Pick<ActionProps, 'title' | 'intro' | 'inputs'>, value: (path: string) => string): DialogWording => ({
  ...(title !== undefined && { title: fillText(title, value) }),
  ...(intro !== undefined && { intro: intro === false ? false : fillText(intro, value) }),
  ...(inputs !== undefined && { inputs: Object.fromEntries(Object.entries(inputs).map(([name, wording]) => [name, filledInput(wording, value)])) }),
})

/** The line under the dialog's title: the block's `intro`, none when it is `false`, else the action's `confirm`. */
export const introOf = (action: ActionModel, wording: DialogWording | undefined) => (wording?.intro === false ? undefined : (wording?.intro ?? action.confirm))

/** The action's inputs as the block words them: its label and help over the action's own. */
export const wordedInputs = (inputs: ActionInputModel[], wording: DialogWording | undefined) =>
  inputs.map((input) => {
    const own = wording?.inputs?.[input.name]
    if (!own) return input
    return { ...input, ...(own.label !== undefined && { label: own.label }), ...(own.help !== undefined && { help: own.help }) }
  })
