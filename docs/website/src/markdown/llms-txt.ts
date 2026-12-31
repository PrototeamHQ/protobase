// The site's llms.txt (https://llmstxt.org): what Protobase is, the feature for each common need, the protobase agent
// skill, and every hand-written page in the sidebar's order as a link to its Markdown, with its description.
import { needs } from './needs'

const origin = 'https://docs.protobase.net'

export const skillPath = '/skills/protobase/SKILL.md'

interface Section {
  title: string
  pages: { path: string; title: string; description?: string }[]
}

// A page's Markdown address, its heading kept: `reference/jobs#mail` is at `/reference/jobs.md#mail`.
function markdownUrl(page: string) {
  const [path, heading] = page.split('#')
  return `${origin}/${path}.md${heading ? `#${heading}` : ''}`
}

export function llmsTxt({ description, sections }: { description: string; sections: Section[] }) {
  const lines = [
    '# Protobase',
    '',
    `> ${description}`,
    '',
    'Every page below is Markdown at its address plus `.md`. The protobase agent skill is the everyday workflow, the checks before calling a change done, and these pages as files it points to; in a project, `npx protobase skill install` writes the skill of the installed version.',
    '',
    '## Find a feature by need',
    '',
    'Look here before writing a trigger, a generated column or code of your own:',
    '',
    ...needs.map(({ need, features }) => `- ${need}: ${features.map(({ name, page }) => `[\`${name}\`](${markdownUrl(page)})`).join(', ')}`),
    '',
    '## Agent skill',
    '',
    `- [protobase skill](${origin}${skillPath}): Build, check and ship a Protobase admin app on Postgres.`,
  ]
  for (const section of sections) {
    lines.push('', `## ${section.title}`, '')
    for (const page of section.pages) lines.push(`- [${page.title}](${markdownUrl(page.path)})${page.description ? `: ${page.description}` : ''}`)
  }
  return `${lines.join('\n')}\n`
}
