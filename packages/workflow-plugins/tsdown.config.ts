import { defineConfig } from 'tsdown'
import { libraryBuild } from '../../scripts/library-build'

export default defineConfig(libraryBuild(['src/index.ts', 'src/gmail/index.ts']))
