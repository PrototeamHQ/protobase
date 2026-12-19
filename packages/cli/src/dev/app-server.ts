import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createServer, searchForWorkspaceRoot, type Plugin } from 'vite'
import { layoutCheck } from '../build/layout-check'
import { uiPackageDir } from '../project/admin-app'
import { bundledImports, bundledPackageDirs } from '../project/bundled-imports'
import { extensionImports, projectStyles, type Extension } from '../project/extensions'
import { faviconLink } from '../project/favicon-link'
import { projectUiPlugin } from '../project/project-ui'
import { sharedModulesPlugin } from '../project/shared-modules'
import { themeLink } from '../project/theme-link'
import { frameHeaders } from '../serve/static-site'
import { projectPackages } from '../version/project-packages'
import { devHost } from './loopback'
import { devFrames } from '../frames/dev-frames'

export type AppServerOptions = {
  appDir: string
  projectDir: string
  extensions: Extension[]
  port: number
  cacheDir?: string
  allowedHosts: string[]
}

// Files the dev server never serves, though they lie in a folder it serves from: Vite's own list, which a list given
// replaces, and the project's own PostgreSQL, whose folder holds its superuser password and data.
const servedFilesDenied = ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**', '**/.protobase/postgres/**']

// The app's browser dependencies, optimised up front: when Vite discovers them while serving the first page
// it re-optimises and answers 504 "Outdated Optimize Dep", which shows up as a blank first load.
const appDependencies = [
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client',
  'lucide-react',
  'zod',
  '@tanstack/react-query',
  '@tanstack/react-table',
  'recharts',
  '@sentry/browser',
  'maplibre-gl',
  'pmtiles',
  'fflate',
  'papaparse',
  'react-map-gl/maplibre',
]

/**
 * The Vite server of `protobase dev` that serves the admin app from `appDir`, with the project's UI, theme and icons,
 * on `port`; `plugins` come first, such as the one that hands the API's requests to its process. A bundled project's
 * page code gets the admin app's own @protobase packages and React.
 */
export const createAppServer = (options: AppServerOptions, plugins: Plugin[]) => {
  const projectDirs = [options.projectDir, ...options.extensions.map((extension) => extension.dir)]
  const bundled = projectPackages(options.projectDir).mode === 'bundled'
  return createServer({
    root: options.appDir,
    configFile: false,
    ...(options.cacheDir && { cacheDir: options.cacheDir }),
    // @protobase/ui is the admin app itself, served from its files: a project's or extension's import of it
    // reaches the same modules instead of a pre-bundled copy, which would hold its own React contexts and
    // cannot load MapLibre's `?worker&url` worker import.
    optimizeDeps: { include: appDependencies, exclude: ['@protobase/ui'] },
    server: {
      // Vite sends these with the page of every navigation, as `protobase serve` does: no other site frames the app.
      headers: frameHeaders,
      // The API answers CORS itself, by the origins `protobase serve` allows, such as a mobile app's; Vite's own would
      // answer its preflights first, allowing only localhost. The app's pages and files are same-origin and need none.
      cors: false,
      host: devHost,
      port: options.port,
      strictPort: true,
      ...(options.allowedHosts.length > 0 && { allowedHosts: options.allowedHosts }),
      fs: { allow: [searchForWorkspaceRoot(options.projectDir), uiPackageDir, ...projectDirs, ...(bundled ? bundledPackageDirs() : [])], deny: servedFilesDenied },
    },
    plugins: [
      ...plugins,
      sharedModulesPlugin(),
      themeLink(options.projectDir),
      faviconLink(options.projectDir),
      projectUiPlugin(options.projectDir, options.extensions),
      ...(bundled ? [bundledImports(projectDirs)] : []),
      extensionImports(options.projectDir, options.extensions),
      projectStyles(options.projectDir, options.extensions),
      layoutCheck(),
      devFrames(options.projectDir),
      react(),
      tailwindcss(),
    ],
  })
}
