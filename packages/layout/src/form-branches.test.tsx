/** @jsxImportSource @protobase/layout */
import { describe, expect, it } from 'vitest'
import { Match, Show, Switch } from './blocks'
import { CreatePage, FieldInput } from './create-page'
import { askedTogether, fieldPlaces, hiddenEverywhere } from './form-branches'
import type { LayoutNode } from './node'

const sourceOf = (node: LayoutNode) => (node.type === 'FieldInput' ? String(node.props.source) : undefined)

const form = (
  <CreatePage>
    <FieldInput source="name" />
    <Show when="@form.made" fallback={<FieldInput source="disk" help="A new disk" />}>
      <FieldInput source="disk" help="The image grows to this" />
      <FieldInput source="user" />
    </Show>
    <Switch fallback={<FieldInput source="iso" />}>
      <Match when="@form.os = 'windows'">
        <FieldInput source="edition" />
      </Match>
      <Match when="@form.os = 'linux'">
        <FieldInput source="edition" help="A distribution" />
      </Match>
    </Switch>
  </CreatePage>
)

describe('askedTogether', () => {
  it('finds a field asked where both places can show, not in the branches of one condition', () => {
    expect(askedTogether(form, sourceOf)).toEqual([])
    expect(askedTogether(<CreatePage><FieldInput source="name" /><Show when="@form.made"><FieldInput source="name" /></Show></CreatePage>, sourceOf)).toEqual(['name'])
  })
})

describe('fieldPlaces', () => {
  it('says what each place of a field shows under', () => {
    const places = fieldPlaces(form, sourceOf)
    expect(places.get('name')).toEqual([{ must: [], mustNot: [] }])
    expect(places.get('disk')).toEqual([{ must: ['@form.made'], mustNot: [] }, { must: [], mustNot: ['@form.made'] }])
    expect(places.get('edition')).toEqual([{ must: ["@form.os = 'windows'"], mustNot: [] }, { must: ["@form.os = 'linux'"], mustNot: ["@form.os = 'windows'"] }])
    expect(places.get('iso')).toEqual([{ must: [], mustNot: ["@form.os = 'windows'", "@form.os = 'linux'"] }])
  })
})

describe('hiddenEverywhere', () => {
  const places = fieldPlaces(form, sourceOf)
  const holding = (held: Record<string, boolean | undefined>) => (when: string) => held[when]

  it('hides a field only when none of its places shows', () => {
    expect(hiddenEverywhere(places.get('user')!, holding({ '@form.made': false }))).toBe(true)
    expect(hiddenEverywhere(places.get('disk')!, holding({ '@form.made': false }))).toBe(false)
    expect(hiddenEverywhere(places.get('iso')!, holding({ "@form.os = 'windows'": false, "@form.os = 'linux'": true }))).toBe(true)
    expect(hiddenEverywhere(places.get('name')!, holding({}))).toBe(false)
  })

  it('hides nothing on a condition still reading', () => {
    expect(hiddenEverywhere(places.get('user')!, holding({ '@form.made': undefined }))).toBe(false)
  })
})
