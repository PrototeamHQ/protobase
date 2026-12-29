import { expect, it } from 'vitest'
import { durationText } from './messages'

it('says how long in hours up to a day, then in days, the number never alone at the end of a line', () => {
  expect([3600, 8 * 3600, 24 * 3600, 30 * 24 * 3600].map(durationText)).toEqual(['hour', '8\u00a0hours', '24\u00a0hours', '30\u00a0days'])
})
