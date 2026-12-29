import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/generate.ts'],
  dts: true,
  unbundle: true,
  fixedExtension: false,
})
