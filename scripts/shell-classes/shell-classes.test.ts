import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { selectorClasses, shellClasses, shellClassesFile, stylesheetClasses } from './shell-classes'

describe('stylesheetClasses', () => {
  it('lists each class a rule names, unescaped, inside :is() and :not() too', () => {
    expect(selectorClasses('.md\\:flex:hover > .a:not(.b)')).toEqual(['md:flex', 'a', 'b'])
    expect(stylesheetClasses('.p-2{padding:1px} @media (min-width:1px){.md\\:p-4{padding:2px}} :is(.gap-1,.gap-2)>*{margin:0}')).toEqual(['gap-1', 'gap-2', 'md:p-4', 'p-2'])
  })
})

describe('the shell classes file', () => {
  it("holds the classes of the shell's stylesheet: after a change to them, run bun run shell-classes:write", async () => {
    expect(JSON.parse(await readFile(shellClassesFile, 'utf8'))).toEqual(await shellClasses())
  }, 60_000)
})
