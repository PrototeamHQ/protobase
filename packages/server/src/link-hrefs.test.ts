import { describe, expect, it } from 'vitest'
import { checkLinkHrefs } from './link-hrefs'

const link = (href: string) => ({ type: 'Link', props: { href }, children: [] })
const page = (...hrefs: string[]) => [{ at: 'Page "home"', config: { type: 'Page', props: {}, children: hrefs.map(link) } }]
const routes = new Set(['home', 'tasks'])

describe('checkLinkHrefs', () => {
  it('takes web and mail links, and paths the server serves outside the app', () => {
    expect(() => checkLinkHrefs(page('https://example.com', 'mailto:a@example.com', 'tel:+3112345678', '/start', '/oidc/staff?request=7', '/-/forms/contact', '/-/organization'), { routes, schemes: [] })).not.toThrow()
  })

  it("refuses a path one of the app's routes holds, which goes in to", () => {
    expect(() => checkLinkHrefs(page('/tasks/7', '/', '/-/account'), { routes, schemes: [] })).toThrow(
      [
        'The links do not fit:',
        '  - Page "home": href "/tasks/7" is a page of the app; give it as `to`, an address, so the app opens it without loading the page again',
        '  - Page "home": href "/" is a page of the app; give it as `to`, an address, such as { kind: \'home\' }, the page the reader opens first, so the app opens it without loading the page again',
        '  - Page "home": href "/-/account" is a page of the app; give it as `to`, an address, such as { kind: \'page\', page: \'account\' }, so the app opens it without loading the page again',
      ].join('\n'),
    )
  })

  it("takes another app's scheme only when the app declares it", () => {
    expect(() => checkLinkHrefs(page('cursor://anysphere.cursor-deeplink/mcp/install?name=app'), { routes, schemes: ['cursor'] })).not.toThrow()
    expect(() => checkLinkHrefs(page('cursor://anysphere.cursor-deeplink/mcp/install?name=app'), { routes, schemes: [] })).toThrow('href "cursor://anysphere.cursor-deeplink/mcp/install?name=app" uses the scheme "cursor:", which the app does not declare; add it to `linkSchemes` to open that app from a link')
  })

  it('finds links at any depth, in dialogs and element props too', () => {
    const dialog = [{ at: 'Dialog "connect"', config: { type: 'Dialog', props: { actions: [link('vscode:mcp/install')] }, children: [] } }]
    expect(() => checkLinkHrefs(dialog, { routes, schemes: [] })).toThrow('Dialog "connect": href "vscode:mcp/install" uses the scheme "vscode:"')
  })

  it('refuses a declared scheme that could run code, or is no scheme', () => {
    expect(() => checkLinkHrefs([], { routes, schemes: ['javascript', 'https', 'Cursor://'] })).toThrow(
      [
        'The links do not fit:',
        '  - linkSchemes: "javascript" cannot be declared: it would run code or read local data in the page',
        '  - linkSchemes: "https" cannot be declared: every link may use it already',
        '  - linkSchemes: "Cursor://" is no scheme: write its name alone in lower case, such as "editor" for editor:// links',
      ].join('\n'),
    )
  })
})
