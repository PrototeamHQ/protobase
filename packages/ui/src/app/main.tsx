import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../styles.css'
import { guarded } from '../lib/guarded'
import { listenForPresses } from '../lib/press-feedback'
import { browserLocale } from '../locale/active-locale'
import { loadTexts } from '../locale/messages'
import { cachedMeta } from '../data/start-cache/cached-meta'
import { openStartCache } from '../data/start-cache/open-start-cache'
import { InternalClientProvider } from '../internal/internal-client'
import { loadInternalClient } from '../internal/load-internal-client'
import { App } from './app'
import { preloadPages } from './lazy-routes'
import { judgesFirstFrame, showFirstFrame } from './first-frame'
import { reportOnceStarted } from './start-screen'
import { restorePage } from './live-update/kept-page'
import { nativeBridgeOf, type NativeBridge } from './native-auth-fetch'
import { showKeyboardAccessoryBar } from './native-keyboard'
import { applyNativeTextSize } from './native-text-size'
import { applyNativeViewport } from './native-viewport'
import { pageApiOrigin, pageSocketOrigin } from './page-api-origin'

const root = document.getElementById('root')
if (!root) throw new Error('index.html needs an element with id "root"')

listenForPresses(document)

const nativeBridge = nativeBridgeOf(window as { Capacitor?: NativeBridge })
if (nativeBridge) {
  applyNativeViewport(document)
  applyNativeTextSize(document.documentElement, nativeBridge.getPlatform())
  void showKeyboardAccessoryBar(nativeBridge)
  // Back on the page the app showed before a live update reloaded it
  const storage = guarded(() => window.sessionStorage, undefined)
  if (storage) restorePage(storage, window.history)
}

// The screens' texts in the browser's language start loading with the start cache, which the app waits for anyway. One
// that does not load leaves the app's own wait for it to say so.
const locale = browserLocale()
const texts = loadTexts(locale).catch(() => undefined)

// The first render already has what the app showed last time, read from the start cache. Nothing in that frame waits
// on code: the texts of the languages it may be in are loaded first, and, when the cache holds a page to draw, the
// pages' code too.
// The hosting platform's own client code, when the server names it in this page. One that does not load is reported
// as any error of the page is once the app started, which it does without it.
const internalClient = loadInternalClient(document, window.location.origin).catch((error: unknown) => {
  reportOnceStarted(document, error, (failure) => window.reportError(failure))
  return {}
})

void openStartCache().then(async (startCache) => {
  const meta = cachedMeta(startCache)
  const [platform] = await Promise.all([internalClient, texts, ...(meta?.locale ? [loadTexts(meta.locale).catch(() => undefined)] : []), ...(meta ? [preloadPages()] : [])])
  const app = (
    <StrictMode>
      {/* The hosting platform's own client code, none unless the server named it */}
      <InternalClientProvider value={platform}>
        <App baseUrl={`${pageApiOrigin() ?? ''}/api/v1`} socketOrigin={pageSocketOrigin()} locale={locale} nativeBridge={nativeBridge} startCache={startCache} />
      </InternalClientProvider>
    </StrictMode>
  )
  if (judgesFirstFrame(window)) return showFirstFrame(root, app)
  createRoot(root).render(app)
})
