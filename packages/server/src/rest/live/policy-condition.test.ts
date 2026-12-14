import { describe, expect, it } from 'vitest'
import type { ColumnType } from './column-constant'
import { combinedCondition, comparedSql, constantsOf, policyCondition } from './policy-condition'
import { policyClass, type PolicyTerm } from './policy-terms'

const columns = new Map<string, ColumnType>([
  ['id', { type: 'int8', enum: false }],
  ['owner_id', { type: 'uuid', enum: false }],
  ['status', { type: 'text', enum: false }],
  ['code', { type: 'varchar', enum: false }],
  ['kind', { type: 'doc_kind', enum: true }],
  ['is_public', { type: 'bool', enum: false }],
  ['score', { type: 'int4', enum: false }],
  ['published_at', { type: 'timestamptz', enum: false }],
  ['label', { type: 'text', enum: false, nondeterministic: true }],
])
const uid = '"auth"."uid"()'
const alice = '0B5A4F0E-6F2A-4A3C-9D4E-1F2A3B4C5D6E'

const termOf = async (using: string) => ((await policyClass(using)) as { term: PolicyTerm }).term
const build = async (using: string, values: Record<string, string | null> = {}) => policyCondition(await termOf(using), new Map(Object.entries(values)), columns)

describe('policyCondition', () => {
  it("compares the row's columns with the caller's values, as the change stream compares their types", async () => {
    expect(await build('(owner_id = auth.uid())', { [uid]: alice })).toEqual({ eq: ['owner_id', alice.toLowerCase()] })
    expect(await build('(score > 3)', { '3': '3' })).toEqual({ gt: ['score', 3] })
    expect(await build("((code)::text = 'x'::text)", { [`('x')::"text"`]: 'x' })).toEqual({ eq: ['code', 'x'] })
    expect(await build("(kind = 'note'::public.doc_kind)", { [`('note')::"public"."doc_kind"`]: 'note' })).toEqual({ eq: ['kind', 'note'] })
    expect(await build("(status = ANY (ARRAY['a'::text, 'b'::text]))", { [`('a')::"text"`]: 'a', [`('b')::"text"`]: 'b' })).toEqual({ in: ['status', ['a', 'b']] })
    expect(await build('((NOT is_public) OR (id IS NOT NULL))')).toEqual({ or: [{ not: { eq: ['is_public', true] } }, { not: { is_null: 'id' } }] })
  })

  it('decides comparisons of caller values when minted, and lets no row in for a value that is null', async () => {
    const role = comparedSql('"auth"."role"()', '=', `('authenticated')::"text"`)
    expect(await build("(auth.role() = 'authenticated'::text)", { [role]: 'true' })).toBe(true)
    expect(await build("(auth.role() = 'authenticated'::text)", { [role]: 'false' })).toBe(false)
    expect(await build('(owner_id = auth.uid())', { [uid]: null })).toBe(false)
    expect(await build('((owner_id = auth.uid()) OR is_public)', { [uid]: null })).toEqual({ eq: ['is_public', true] })
    expect(await build('(NOT (owner_id = auth.uid()))', { [uid]: null })).toEqual({ refused: 'compares with a caller value that is null, under NOT' })
  })

  it('refuses what the change stream compares differently from Postgres', async () => {
    expect(await build("(status > 'm'::text)", { [`('m')::"text"`]: 'm' })).toEqual({ refused: 'compares status, of type text, in a way the change stream does not' })
    expect(await build('(published_at IS NULL)')).toEqual({ is_null: 'published_at' })
    expect(await build("(published_at = '2026-01-01'::timestamptz)", { [`('2026-01-01')::"timestamptz"`]: '2026-01-01 00:00:00+00' })).toEqual({ refused: 'compares published_at, of type timestamptz, in a way the change stream does not' })
    expect(await build("(label <> 'blocked'::text)", { [`('blocked')::"text"`]: 'blocked' })).toEqual({ refused: 'compares label, of type text, in a way the change stream does not' })
    expect(await build('status')).toEqual({ refused: 'tests status, which is no boolean column, as a condition' })
  })

  it('lists the caller values a term needs', async () => {
    expect(constantsOf(await termOf("((owner_id = auth.uid()) AND (auth.role() = 'authenticated'::text))"))).toEqual([uid, comparedSql('"auth"."role"()', '=', `('authenticated')::"text"`)])
  })
})

describe('combinedCondition', () => {
  it('lets in what any permissive policy and every restrictive one let in, and nothing without a permissive one', () => {
    expect(combinedCondition([{ eq: ['a', 1] }, { eq: ['b', 2] }], [{ is_null: 'c' }])).toEqual({ and: [{ or: [{ eq: ['a', 1] }, { eq: ['b', 2] }] }, { is_null: 'c' }] })
    expect(combinedCondition([true, { eq: ['a', 1] }], [])).toBe(true)
    expect(combinedCondition([], [{ is_null: 'c' }])).toBe(false)
  })
})
