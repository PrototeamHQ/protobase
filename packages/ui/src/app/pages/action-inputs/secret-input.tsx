import type { CSSProperties } from 'react'
import { Input } from '../../../primitives/input'
import { Textarea } from '../../../primitives/textarea'

// csstype has no key for it; every current browser engine draws it.
const masked: CSSProperties & { WebkitTextSecurity: 'disc' } = { WebkitTextSecurity: 'disc' }

type SecretInputProps = { name: string; value: string; invalid: boolean; onChange: (value: string) => void }

// What keeps the value off the screen and out of every helper that would keep or read it, on one line or several
const secretProps = {
  autoComplete: 'off',
  style: masked,
  autoCorrect: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
  'data-1p-ignore': true,
  'data-lpignore': 'true',
  'data-bwignore': true,
  'data-form-type': 'other',
  'data-gramm': 'false',
  'data-gramm_editor': 'false',
  'data-enable-grammarly': 'false',
} as const

/**
 * A secret input's field. Not a password input: browsers offer to save the value of any password input, and some to
 * generate one. Instead a text input drawn as discs, so the value never shows on screen. `autocomplete="off"` keeps it
 * out of the browser's form history and saved session, which keep a text input's value as they never do a password's.
 * Its type never changes at runtime, so no show/hide toggle: a browser may treat an input that was ever a password as
 * one. The data attributes ask password managers and writing assistants, in each one's documented words, to skip the
 * field, and the autocorrect ones keep keyboards out.
 */
export const SecretInput = ({ name, value, invalid, onChange }: SecretInputProps) => <Input type="text" name={name} {...secretProps} value={value} invalid={invalid} onChange={(event) => onChange(event.target.value)} />

/**
 * A secret of several lines, such as a `.env` file's variables: a box that grows with its lines, each character drawn as
 * a disc as a secret input's are, its line breaks kept, and skipped by the same helpers.
 */
export const SecretLinesInput = ({ name, value, invalid, onChange }: SecretInputProps) => <Textarea name={name} {...secretProps} value={value} invalid={invalid} onChange={(event) => onChange(event.target.value)} />
