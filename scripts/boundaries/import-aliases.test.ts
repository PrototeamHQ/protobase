import { expect, it } from 'vitest'
import { undeclaredAliases } from './import-aliases'

it('names the aliases of packages the dependencies do not list', () => {
  const imports = { '#own': './own.js', '#email': '@acme/server/email', '#react': 'react/jsx-runtime', '#gone': 'gone', '#scoped': '@acme/gone/sub', '#inherited': 'constructor' }
  expect(undeclaredAliases({ imports, dependencies: { '@acme/server': '*', react: '*' } })).toEqual(['#gone → gone', '#scoped → @acme/gone/sub', '#inherited → constructor'])
  expect(undeclaredAliases({})).toEqual([])
})
