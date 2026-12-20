import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { build } from 'vite'
import type { FrameDeclaration } from './frame-declarations'
import type { BuiltFrame } from './frame-page'

const scriptFile = 'frame.js'

/**
 * Bundles a frame's entry module with everything it imports into one script and one stylesheet: no chunks, every
 * asset inlined as a `data:` URL, as its page loads nothing from the network. Its imports resolve from the project.
 * Tailwind compiles its stylesheets, so one that imports `@protobase/ui/frame.css` draws the app's components as the
 * app does, with the utilities of its own files too.
 */
export const bundleFrame = async ({ bundle }: Pick<FrameDeclaration, 'bundle'>, { dev = false } = {}): Promise<BuiltFrame> => {
  const scratch = await mkdtemp(path.join(tmpdir(), 'protobase-frame-'))
  try {
    await build({
      configFile: false,
      root: path.dirname(bundle),
      publicDir: false,
      logLevel: 'warn',
      plugins: [tailwindcss()],
      mode: dev ? 'development' : 'production',
      build: {
        outDir: scratch,
        emptyOutDir: false,
        copyPublicDir: false,
        minify: !dev,
        sourcemap: dev ? 'inline' : false,
        target: 'es2022',
        modulePreload: false,
        cssCodeSplit: false,
        assetsInlineLimit: () => true,
        rolldownOptions: {
          input: bundle,
          output: { format: 'es', codeSplitting: false, entryFileNames: scriptFile, assetFileNames: '[name][extname]' },
        },
      },
    })
    const files = await readdir(scratch)
    const styles = await Promise.all(files.filter((file) => file.endsWith('.css')).sort().map((file) => readFile(path.join(scratch, file), 'utf8')))
    return { script: await readFile(path.join(scratch, scriptFile), 'utf8'), styles: styles.join('\n') }
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}
