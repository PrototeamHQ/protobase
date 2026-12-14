import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/pdf.ts'],
  unbundle: true,
  fixedExtension: false,
  dts: true,
})
