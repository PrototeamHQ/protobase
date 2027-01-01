import { defineConfig } from 'tsdown'
import { libraryBuild } from '../../scripts/library-build'

export default defineConfig(libraryBuild(['src/index.ts', 'src/internal.ts', 'src/png-icons.ts']))
