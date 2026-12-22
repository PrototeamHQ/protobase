import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { compile } from '@tailwindcss/node'
import { Scanner } from '@tailwindcss/oxide'
import postcss from 'postcss'

/** Where @protobase/ui's stylesheet is, which the shell's CSS is compiled from. */
export const uiSourceDir = path.join(import.meta.dirname, '../../packages/ui/src')

/** Where the list of the shell's classes is kept, which the server checks app trees against. */
export const shellClassesFile = path.join(import.meta.dirname, '../../packages/layout/src/shell-classes.json')

const unescape = (name: string) => name.replace(/\\([0-9a-fA-F]{1,6}) ?|\\(.)/g, (_, hex: string | undefined, char: string | undefined) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : char!))

/** The class names in a selector, those inside :is(), :where() and :not() too, unescaped: `.md\:flex` is `md:flex`. */
export const selectorClasses = (selector: string) => [...selector.matchAll(/\.((?:\\[0-9a-fA-F]{1,6} ?|\\.|[\w-]|[^\x00-\x7f])+)/g)].map(([, name]) => unescape(name!))

/** Every class a stylesheet has a rule for, sorted. */
export const stylesheetClasses = (css: string) => {
  const found = new Set<string>()
  postcss.parse(css).walkRules((rule) => {
    for (const selector of rule.selectors) for (const name of selectorClasses(selector)) found.add(name)
  })
  return [...found].sort()
}

/** The classes of the shell's stylesheet, as Tailwind compiles @protobase/ui's `styles.css` from its sources. */
export const shellClasses = async () => {
  const compiler = await compile(await readFile(path.join(uiSourceDir, 'styles.css'), 'utf8'), { base: uiSourceDir, onDependency: () => {} })
  const scanner = new Scanner({ sources: compiler.sources })
  return stylesheetClasses(compiler.build(scanner.scan()))
}
