import { QueryClient } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { createClient } from '@protobase/client'
import { ApiProvider } from '../../data/api-provider'
import { keys } from '../../data/query-keys'
import { AppTexts } from './app-texts'
import { useTranslation } from './use-translation'

const Lines = ({ count }: { count: number }) => {
  const { t, ready } = useTranslation('invoices')
  return <span data-ready={ready}>{t('send.lines', { count })}</span>
}

const html = (loaded: boolean) => {
  const queries = new QueryClient()
  if (loaded) queries.setQueryData(keys.texts('invoices', 'nl'), { locale: 'nl', messages: { 'invoices:send.lines': '{count, plural, one {# regel} other {# regels}}' } })
  return renderToStaticMarkup(
    <ApiProvider client={createClient()} queryClient={queries}>
      <AppTexts.Provider value={{ locale: 'nl', messages: {} }}>
        <Lines count={3} />
      </AppTexts.Provider>
    </ApiProvider>,
  )
}

describe('useTranslation', () => {
  it("formats a message of its namespace in the user's language, by its key without the namespace", () => {
    expect(html(true)).toBe('<span data-ready="true">3 regels</span>')
  })

  it('gives the key while the namespace loads', () => {
    expect(html(false)).toBe('<span data-ready="false">send.lines</span>')
  })
})
