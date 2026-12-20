import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { Client, SignInStatus } from '@protobase/client'
import { ApiProvider } from '../data/api-provider'
import { MetaContext } from '../data/meta-context'
import type { MetaData } from '../data/meta-data'
import { ToastProvider } from '../toasts'
import { ProjectUiContext } from './pages/project-ui'

// The sign-in page runs the shell's own actions its notices name for someone not signed in, such as a flow whose dialog
// shows the steps to use a template. It has no session and no `/meta`, so it draws them with the API as anyone may call
// it and the dialogs the sign-in status serves.

type SignedOutApi = { baseUrl?: string; client?: Client }

const SignedOutApiContext = createContext<SignedOutApi>({})

/** The app's API, as the app is given it, for what draws before anyone signs in. */
export const SignedOutApiProvider = SignedOutApiContext.Provider

/** Draws `children`, the actions of the sign-in page's notices, with the API called without a session and the dialogs `options` serves. */
export const SignedOutActions = ({ options, appName, children }: { options: SignInStatus; appName: string; children: ReactNode }) => {
  const { baseUrl, client } = useContext(SignedOutApiContext)
  // What a dialog draws reads from `/meta`, of which the sign-in page has only the dialogs its actions open
  const meta = useMemo((): MetaData => ({ etag: '', appName, resources: {}, views: {}, pages: {}, permissions: {}, dialogs: options.dialogs ?? [] }), [appName, options.dialogs])
  return (
    <ApiProvider {...(baseUrl && { baseUrl })} {...(client && { client })}>
      <MetaContext.Provider value={meta}>
        <ProjectUiContext.Provider value={{}}>
          <ToastProvider>{children}</ToastProvider>
        </ProjectUiContext.Provider>
      </MetaContext.Provider>
    </ApiProvider>
  )
}
