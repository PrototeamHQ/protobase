import { cardForms } from './card-forms'
import { callForms } from './call-form'
import { contentBlockForms } from './content-block-forms'
import { logStreamForms } from './log-stream-form'
import { revealForms } from './reveal-form'
import { stepUpForms } from './step-up-form'
import { conditionForms } from './condition-forms'
import { focusForms } from './focus-forms'
import { contentForms } from './content-forms'
import { createForms } from './create-forms'
import { dataForms } from './data-forms'
import { dialogForms } from './dialog-forms'
import { pageFormForms } from './page-form-forms'
import { diffForms } from './diff-form'
import { fieldForms } from './field-forms'
import { graphForms } from './graph-form'
import { listForms } from './list-forms'
import { listPageForms } from './list-page-forms'
import { recordPageForms } from './record-page-forms'
import { paramForms } from './param-forms'
import { structureForms } from './structure-forms'
import type { TextForm } from './text-form'
import { threadForms } from './thread-forms'

/**
 * The built-in blocks' text forms, by block type. A block missing here, such as `Grid`, `Box` or `Tabs`, holds others
 * and reads as their text (`childrenText`). A form of one's own can call the built-in one and wrap or rework its text.
 */
export const textForms: Readonly<Record<string, TextForm>> = { ...structureForms, ...conditionForms, ...contentForms, ...dataForms, ...listForms, ...paramForms, ...threadForms, ...fieldForms, ...diffForms, ...graphForms, ...dialogForms, ...pageFormForms, ...cardForms, ...listPageForms, ...recordPageForms, ...createForms, ...focusForms, ...callForms, ...contentBlockForms, ...logStreamForms, ...revealForms, ...stepUpForms }
