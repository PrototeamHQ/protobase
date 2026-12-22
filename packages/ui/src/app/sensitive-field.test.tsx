import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { FieldModel } from '@protobase/schema'
import { SensitiveField } from './sensitive-field'

const token: FieldModel = { name: 'api_token', column: 'api_token', type: 'text', filterable: false, sortable: false, aliases: [], nullable: true, readOnly: false, sensitive: true }

const shown = (locked: boolean) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <SensitiveField field={token} value="" reveal={async () => 'secret'} locked={locked} onChange={() => {}} />
    </QueryClientProvider>,
  )

describe('a sensitive field', () => {
  it('is left out of session recordings, shown or edited', () => {
    expect(shown(true)).toMatch(/^<div data-sensitive="">/)
    expect(shown(false)).toMatch(/^<div data-sensitive="">/)
  })
})
