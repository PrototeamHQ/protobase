import { describe, expect, it } from 'vitest'
import { typesTsconfig } from './tsconfig'

const alone = '{\n  "extends": "@protobase/types/tsconfig.json"\n}\n'
const rewrite = (text?: string) => typesTsconfig('tsconfig.json', text)

describe('typesTsconfig', () => {
  it('is the extends line alone for a project without one, or with only what the preset sets too', () => {
    const starter = {
      extends: './.protobase/tsconfig.json',
      compilerOptions: { target: 'es2023', lib: ['ES2023', 'DOM', 'DOM.Iterable'], module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx', strict: true, skipLibCheck: true, noEmit: true, types: ['node'] },
      exclude: ['node_modules', './dist/'],
    }
    expect(rewrite()).toEqual({ text: alone, kept: [] })
    expect(rewrite(JSON.stringify(starter))).toEqual({ text: alone, kept: [] })
  })

  it("changes only extends beside the project's own options, comments included, and names those", () => {
    const own = (base: string) => `{
  // The app's.
  "extends": ${base},
  "compilerOptions": { "strict": true, "target": "ES2022", "paths": { "~/*": ["./src/*"] }, },
  "include": ["src"]
}
`
    const first = rewrite(own('"./.protobase/tsconfig.json"'))
    expect(first).toEqual({ text: own('"@protobase/types/tsconfig.json"'), kept: ['compilerOptions.target', 'compilerOptions.paths', 'include'] })
    expect(rewrite(first.text)).toEqual({ text: first.text, kept: [] })
  })

  it('adds extends where there is none, and puts the preset under the bases the project has', () => {
    expect(rewrite('{\n  "files": ["a.ts"]\n}\n').text).toBe('{\n  "extends": "@protobase/types/tsconfig.json",\n  "files": ["a.ts"]\n}\n')
    const bases = rewrite('{ "extends": ["../base.json", "./.protobase/tsconfig.json"] }')
    expect(bases).toEqual({ text: '{ "extends": ["@protobase/types/tsconfig.json","../base.json"] }', kept: ['extends ../base.json'] })
    expect(rewrite(bases.text).text).toBe(bases.text)
  })

  it('refuses a file that is not JSON, naming it', () => {
    expect(() => rewrite('{ "extends": ')).toThrow('tsconfig.json is not JSON')
  })
})
