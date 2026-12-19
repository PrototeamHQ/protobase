import { defineConfig } from 'tsdown'

// The client and the protocol its host shares, each an entry; tests are left out.
export default defineConfig({
  entry: ['src/index.ts', 'src/protocol.ts'],
  fixedExtension: false,
  platform: 'browser',
  dts: true,
})
