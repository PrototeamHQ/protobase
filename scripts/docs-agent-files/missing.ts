import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

const origin = 'https://docs.protobase.net'

// What a built docs site (`dist`) lacks of what chat assistants are pointed at: llms.txt, every page of this site it
// links, the protobase skill's SKILL.md among them, the headings it links, looked up in each page's HTML, and every file
// SKILL.md links relative to itself.
export function missing(dist: string) {
  const llms = join(dist, 'llms.txt')
  if (!existsSync(llms)) return ['/llms.txt']
  const found: string[] = []
  const check = (path: string) => {
    if (!existsSync(join(dist, path))) found.push(path)
  }
  const links = [...readFileSync(llms, 'utf8').matchAll(/\]\(([^)#]+)(?:#([^)]*))?\)/g)]
    .filter((match) => match[1]!.startsWith(`${origin}/`))
    .map((match) => ({ path: match[1]!.slice(origin.length), heading: match[2] }))
  const paths = [...new Set(links.map((link) => link.path))]
  paths.forEach(check)
  for (const { path, heading } of links) {
    if (!heading || found.includes(path)) continue
    const html = join(dist, path.replace(/\.md$/, ''), 'index.html')
    if (!existsSync(html) || !readFileSync(html, 'utf8').includes(` id="${heading}"`)) found.push(`${path}#${heading}`)
  }

  const skill = paths.find((path) => path.endsWith('/SKILL.md'))
  if (!skill) return [...found, 'a link to SKILL.md in /llms.txt']
  if (found.includes(skill)) return found
  const relative = [...readFileSync(join(dist, skill), 'utf8').matchAll(/\]\(([^)#:]+)(?:#[^)]*)?\)/g)].map((match) => match[1]!)
  for (const link of relative) check(posix.join(posix.dirname(skill), link))
  return found
}
