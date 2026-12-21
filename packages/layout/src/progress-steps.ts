import type { Styled } from './block-props'
import { defineBlock } from './create-node'

/**
 * The steps of a longer piece of work, such as a promotion's, from the list `source` the record around it holds, such
 * as a function's answer: each row's `label` field, and its `state` field, `done`, `running`, `failed`, or anything
 * else for one still waiting. A screen reader hears each change, as the list is a live region.
 */
export type ProgressStepsProps = Styled & { source: string; label?: string; state?: string }

export const ProgressSteps = defineBlock<ProgressStepsProps>('ProgressSteps', false)

/** What a step's state reads as: one of the four a list of steps draws. */
export const stepState = (value: unknown): 'done' | 'running' | 'failed' | 'pending' => (value === 'done' || value === 'running' || value === 'failed' ? value : 'pending')
