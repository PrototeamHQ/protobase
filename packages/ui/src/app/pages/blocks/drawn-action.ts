import type { ActionProps } from '@protobase/layout'

/** An `Action` block's props as it draws: its label's lines already the one that holds, as its tree's renderer fills it. */
export type DrawnActionProps = Omit<ActionProps, 'label'> & { label?: string }
