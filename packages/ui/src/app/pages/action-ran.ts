import { createContext, useContext } from 'react'
import type { ActionModel } from '@protobase/schema'
import type { LayoutRecord } from './record-scope'

/**
 * Hears each action an `Action` block ran, once it succeeded, with the record it ran on, such as a `ShownFile` moving
 * on to the next file after a verdict on the one it shows.
 */
export type ActionRan = (action: ActionModel, on: LayoutRecord | undefined) => void

export const ActionRanContext = createContext<ActionRan | undefined>(undefined)

export const useActionRan = () => useContext(ActionRanContext)
