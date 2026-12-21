import { defineConfig } from 'tsdown'

// The plugin is one module.
export default defineConfig({
  entry: ['src/index.ts'],
  fixedExtension: false,
  platform: 'neutral',
  dts: true,
})
