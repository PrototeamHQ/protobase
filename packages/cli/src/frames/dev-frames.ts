import path from 'node:path'
import type { Plugin } from 'vite'
import { framePageHeaders } from '../serve/static-site'
import { bundleFrame } from './bundle-frame'
import { findAllFrames } from './find-frames'
import { framePage } from './frame-page'
import { framesFolder } from './frames-folder'

const pagePath = new RegExp(`^/${framesFolder}/([A-Z][A-Za-z0-9]*)\\.html$`)

/**
 * `protobase dev`'s frame pages: `/frames/<Name>.html` is the frame's bundle as it is now, built each time it is asked
 * for, the project's own or an extension's, so a page reload draws the frame's latest code. `/meta` names these pages in development, unchecked.
 */
export const devFrames = (projectDir: string, extensions: readonly string[] = [], moduleDirs: readonly string[] = []): Plugin => ({
  name: 'protobase-dev-frames',
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const name = pagePath.exec(new URL(request.url ?? '/', 'http://dev').pathname)?.[1]
      if (name === undefined) return next()
      const ignore = [path.join(projectDir, 'dist'), ...(moduleDirs.length ? [path.join(projectDir, 'modules')] : [])]
      void findAllFrames(projectDir, [...extensions, ...moduleDirs], ignore).then(async (frames) => {
        const declared = frames.get(name)
        if (!declared) {
          response.statusCode = 404
          return response.end(`No frame "${name}" is declared in the project or an extension of it`)
        }
        const page = framePage(name, await bundleFrame(declared, { dev: true }))
        for (const [header, value] of Object.entries({ ...framePageHeaders, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' })) response.setHeader(header, value)
        response.end(page)
      }).catch(next)
    })
  },
})
