import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Details, Summary } from '@protobase/layout'
import { CreateSessionProvider, type CreateSession } from '../../create/create-session'
import { DetailsBlock } from './details'
import { keptOpen } from './kept-open'

const drawn = (open: boolean | undefined, kept: boolean | undefined) => {
  const node = Details({ name: 'advanced', ...(open !== undefined && { open }), children: Summary({ children: 'Advanced options' }) })
  const session = { opened: { isOpen: () => kept, set: () => undefined } } as unknown as CreateSession
  return renderToStaticMarkup(
    <CreateSessionProvider value={session}>
      <DetailsBlock node={node} slots={{}}>{['Advanced options']}</DetailsBlock>
    </CreateSessionProvider>,
  )
}

describe('a named Details on a create page', () => {
  it('starts as its tree says while the address says nothing of it', () => {
    expect(drawn(true, undefined)).toContain('<details open=""')
    expect(drawn(undefined, undefined)).not.toContain('open=""')
  })

  it('opens or closes as the address keeps it', () => {
    expect(drawn(true, false)).not.toContain('open=""')
    expect(drawn(undefined, true)).toContain('<details open=""')
  })
})

describe('keptOpen', () => {
  it("reads the address's true or false, and nothing else", () => {
    expect([keptOpen('true'), keptOpen('false'), keptOpen(undefined), keptOpen('yes')]).toEqual([true, false, undefined, undefined])
  })
})
