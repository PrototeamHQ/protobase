import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts', 'src/server.ts', 'src/pdf.ts'],
  unbundle: true,
  fixedExtension: false,
  dts: true,
})
