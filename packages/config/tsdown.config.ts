import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/option-messages.ts'],
  unbundle: true,
  fixedExtension: false,
  dts: true,
})
