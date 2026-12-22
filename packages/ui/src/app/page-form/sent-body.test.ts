import { describe, expect, it } from 'vitest'
import { sentBody } from './sent-body'

const lookup = (path: string) => ({ first_name: 'Sam', name: 'Ada' })[path]

describe('what a form sends', () => {
  it('sends the answers as they were given without a body, never filling what the person typed', () => {
    expect(sentBody(undefined, { subject: 'Hello {{first_name}}', title: '{{name}}' }, lookup)).toEqual({ subject: 'Hello {{first_name}}', title: '{{name}}' })
  })

  it('fills a body as written from the page', () => {
    expect(sentBody({ greeting: 'Hello {{first_name}}' }, { subject: 'x' }, lookup)).toEqual({ greeting: 'Hello Sam' })
  })
})
