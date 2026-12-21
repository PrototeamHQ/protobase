import type { StorybookConfig } from '@storybook/react-vite'
import tailwindcss from '@tailwindcss/vite'
import { mergeConfig } from 'vite'

// The docs site publishes the Storybook it builds with PROTOBASE_STORYBOOK_DOCS=true, which leaves out the stories of
// what is no public API (packages/ui/internal-stories); the play tests run them all.
const docsBuild = process.env.PROTOBASE_STORYBOOK_DOCS ?? 'false'
if (docsBuild !== 'true' && docsBuild !== 'false') throw new Error(`PROTOBASE_STORYBOOK_DOCS is ${docsBuild}: set it to true or false`)

const config: StorybookConfig = {
  stories: ['../packages/*/src/**/*.stories.tsx', ...(docsBuild === 'true' ? [] : ['../packages/ui/internal-stories/*.stories.tsx'])],
  addons: ['@storybook/addon-docs'],
  // Protobase's favicon and the lockup manager.ts shows.
  staticDirs: [{ from: './brand', to: '/' }],
  framework: '@storybook/react-vite',
  viteFinal: (viteConfig) =>
    mergeConfig(viteConfig, {
      plugins: [tailwindcss()],
      // Live stories call /api/v1 on the Storybook origin; PROTOBASE_API says where the ERP server runs.
      server: { proxy: { '/api': { target: process.env.PROTOBASE_API ?? 'http://localhost:8787', changeOrigin: true } } },
      // The auth email stories render @protobase/server's templates, whose mailer loads nodemailer only to send.
      build: { rollupOptions: { external: ['nodemailer'] } },
    }),
}

export default config
