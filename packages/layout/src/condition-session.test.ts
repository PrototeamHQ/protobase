import { describe, expect, it } from 'vitest'
import { Page, Show } from './blocks'
import { conditionFindings } from './check-condition'
import { evaluateCondition, parseCondition, type Condition } from './condition'
import { readerConditionValues, sessionFactOf } from './condition-reader'
import { Text } from './elements'
import type { PageModel } from './page'
import { prunePage, type CallerAccess } from './prune-page'
import { readerOnlyHolds } from './reader-show'
import { renderText } from './text/render-text'
import { not, session } from './typed/record'

const parsed = (source: string): Condition => {
  const result = parseCondition(source)
  if (!result.ok) throw new Error(result.message)
  return result
}

const guest = { id: 'u-1', roles: ['member'], facts: { guest: true, plan: 'free' } }
const person = { id: 'u-2', roles: ['member'], facts: { guest: false } }
const visitor = { roles: ['anonymous'] }

const holds = (source: string, reader: typeof guest | typeof person | typeof visitor) => evaluateCondition(parsed(source), readerConditionValues(reader))

describe('@session in a condition', () => {
  it('reads a fact of the session by name', () => {
    expect(parsed('@session.guest = true').paths).toEqual(['@session.guest'])
    expect(sessionFactOf('@session.guest')).toBe('guest')
    expect(sessionFactOf('@user.id')).toBeUndefined()
    expect(holds('@session.guest = true', guest)).toBe(true)
    expect(holds('@session.guest = true', person)).toBe(false)
    expect(holds('@session.plan = "free" AND @user.roles:"member"', guest)).toBe(true)
  })

  it('holds a comparison with a fact the session has no value for for nobody', () => {
    expect(holds('@session.guest = true', visitor)).toBe(false)
    expect(holds('@session.guest = false', visitor)).toBe(false)
    expect(holds('NOT @session.guest = true', visitor)).toBe(true)
  })

  it('refuses a path that is no fact name', () => {
    expect(parseCondition('@session.Guest = true')).toMatchObject({ ok: false, message: expect.stringContaining('@session.Guest is no session fact') })
    expect(parseCondition('@session.guest.kind = "a"')).toMatchObject({ ok: false, message: expect.stringContaining('is no session fact') })
  })

  it('is no field the record must have', () => {
    expect(conditionFindings('@session.guest = true', { models: {}, scope: { stack: [] }, params: new Set() }).problems).toEqual([])
  })

  it('is decided for the reader alone, as @user is', () => {
    expect(readerOnlyHolds('@session.guest = true', guest)).toBe(true)
    expect(readerOnlyHolds('@session.guest = true', person)).toBe(false)
  })
})

describe('a Show on a session fact', () => {
  const page: PageModel = { name: 'p', title: 'p', tree: Page({ title: 'p', children: Show({ when: '@session.guest = true', children: Text({ children: 'Keep this app' }) }) }) }
  const access = (reader: CallerAccess['reader']): CallerAccess => ({ models: {}, permissions: {}, actions: () => new Set(), reader })

  it('is left out of /meta for a session it fails for', () => {
    expect(prunePage(page, [], access(guest))?.tree.children).toHaveLength(1)
    expect(prunePage(page, [], access(person))?.tree.children).toHaveLength(0)
  })

  it('reads in its text form as the session decides', () => {
    expect(renderText(page.tree.children[0] as ReturnType<typeof Show>, { reader: person })).toBe('')
    expect(renderText(page.tree.children[0] as ReturnType<typeof Show>, { reader: guest })).toBe('Keep this app')
  })
})

describe('the builder', () => {
  it('compares a fact with a value', () => {
    expect(session('guest').eq(true).text).toBe('@session.guest = true')
    expect(session('plan').ne('free').text).toBe('@session.plan != "free"')
    expect(not(session('guest').eq(true)).text).toBe('NOT @session.guest = true')
  })
})
