import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SyncSides, type SideChange } from './sync-sides'

const change = (side: SideChange['side'], who: string, verb: string, after: string): SideChange => ({ side, who, verb, fields: [{ name: 'score', label: 'Score', before: '41', after }] })
const changes = [change('theirs', 'Ben', 'changed it in CRM', '71'), change('mine', 'Ada', 'changed it here', '55')]
const wordsOf = (html: string) => [...html.matchAll(/<label.*?<\/label>/g)].map(([card]) => card.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())

describe('SyncSides', () => {
  it('has a radio for each side, with its value and who changed it, and none chosen at first', () => {
    const html = renderToStaticMarkup(<SyncSides name="side-score" changes={changes} value={undefined} onChange={() => {}} />)
    expect(wordsOf(html)).toEqual(['Ben changed it in CRM Score 41 → 71', 'Ada changed it here Score 41 → 55'])
    expect([...html.matchAll(/type="radio"[^>]*value="(\w+)"/g)].map((match) => match[1])).toEqual(['theirs', 'mine'])
    expect(html).not.toContain('checked')
  })

  it('marks the side chosen, and tells which one is', () => {
    const chosen: string[] = []
    const props = { name: 'side-score', changes, value: 'theirs', onChange: (side: string) => chosen.push(side) } as const
    expect(renderToStaticMarkup(<SyncSides {...props} />)).toMatch(/checked=""[^>]*value="theirs"|value="theirs"[^>]*checked=""/)
    ;(SyncSides(props) as ReactElement<{ onChange: (side: string) => void }>).props.onChange('mine')
    expect(chosen).toEqual(['mine'])
  })
})
