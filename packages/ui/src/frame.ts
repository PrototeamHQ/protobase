// The app's own components for a frame element's page (`frame()` of @protobase/layout), without the app around them,
// so a frame's bundle holds only these and what they import. `@protobase/ui/frame.css` styles them as the app does.
export { Button, buttonClass, type ButtonProps } from './primitives/button'
export { Dialog, type DialogProps } from './primitives/dialog'
export { Spinner } from './primitives/spinner'
export { Field, type FieldProps } from './record-view/field'
export { Input, type InputProps } from './primitives/input'
export { Textarea, type TextareaProps } from './primitives/textarea'
export { Select, type SelectProps } from './primitives/select'
export { Switch, type SwitchProps } from './primitives/switch'
export { Checkbox, type CheckboxProps } from './primitives/checkbox'
export { Segmented, type SegmentedOption, type SegmentedProps } from './primitives/segmented'
export { Choices, type ChoiceOption, type ChoicesProps } from './primitives/choices'
export { Badge, type BadgeProps } from './primitives/badge'
export { Skeleton } from './primitives/skeleton'
// Loads only these parts' texts in a language and draws them in it; the frame's page awaits it before it renders them.
export { showPartTextsIn as showTextsIn } from './locale/messages'
