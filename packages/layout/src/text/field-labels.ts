import type { FieldFormat } from '@protobase/schema'

/** How a field of the record around a tree reads: its label, the labels of its enum values, its view's format and an `icon` format's label. */
export type TextFieldLabels = { label?: string; valueLabels?: Record<string, string>; format?: FieldFormat; iconLabel?: string }
