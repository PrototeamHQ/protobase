import { expect, it } from 'vitest'
import { addedCode } from './added-code'

it('takes the place of what an input of one line held', () => {
  expect(addedCode('old', '123', false)).toBe('123')
})

it('goes on a line of its own under what was typed or said', () => {
  expect(addedCode('two ball valves', '123', true)).toBe('two ball valves\n123')
  expect(addedCode('two ball valves\n', '123', true)).toBe('two ball valves\n123')
  expect(addedCode(undefined, '123', true)).toBe('123')
})
