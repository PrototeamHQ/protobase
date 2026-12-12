import { describe, expect, it } from 'vitest'
import { policyClass } from './policy-terms'

// Each policy as Postgres 18's pg_get_expr writes it with an empty search path, from the scout fixture's policies.
describe('policyClass', () => {
  it('follows the row compared with constants and the caller’s claims, evaluating the claims as SQL', async () => {
    expect(await policyClass('(owner_id = auth.uid())')).toEqual({ class: 'A', term: { compare: '=', left: { column: 'owner_id' }, right: { constant: '"auth"."uid"()' } } })
    expect(await policyClass('(owner_id = ( SELECT auth.uid() AS uid))')).toEqual({ class: 'A', term: { compare: '=', left: { column: 'owner_id' }, right: { constant: '"auth"."uid"()' } } })
    expect(await policyClass("(org_id = (((auth.jwt() -> 'app_metadata'::text) ->> 'org_id'::text))::uuid)")).toEqual({
      class: 'A',
      term: { compare: '=', left: { column: 'org_id' }, right: { constant: `((("auth"."jwt"()) -> (('app_metadata')::"text")) ->> (('org_id')::"text"))::"uuid"` } },
    })
    expect(await policyClass("(owner_id = (current_setting('request.jwt.claim.sub'::text, true))::uuid)")).toEqual({
      class: 'A',
      term: { compare: '=', left: { column: 'owner_id' }, right: { constant: `(pg_catalog.current_setting(('request.jwt.claim.sub')::"text", true))::"uuid"` } },
    })
    expect(await policyClass("(code = ((auth.jwt() ->> 'code'::text))::character varying(3))")).toEqual({
      class: 'A',
      term: { compare: '=', left: { column: 'code' }, right: { constant: `(("auth"."jwt"()) ->> (('code')::"text"))::"pg_catalog"."varchar"(3)` } },
    })
    for (const clause of ['LIMIT 0', 'OFFSET 1', 'HAVING false', 'GROUP BY 1', 'ORDER BY 1']) {
      expect(await policyClass(`(owner_id = ( SELECT auth.uid() AS uid ${clause}))`)).toEqual({ class: 'C', reason: 'compares an expression with =' })
    }
    expect(await policyClass("(auth.role() = 'authenticated'::text)")).toEqual({ class: 'A', term: { compare: '=', left: { constant: '"auth"."role"()' }, right: { constant: `('authenticated')::"text"` } } })
  })

  it('follows lists, null tests, boolean columns, NOT, AND and OR, and a varchar column cast to text', async () => {
    expect(await policyClass("(status = ANY (ARRAY['published'::text, 'archived'::text]))")).toEqual({ class: 'A', term: { in: { column: 'status' }, values: [`('published')::"text"`, `('archived')::"text"`] } })
    expect(await policyClass('(is_public AND (deleted_at IS NULL))')).toEqual({ class: 'A', term: { and: [{ truthy: 'is_public' }, { isNull: 'deleted_at', negated: false }] } })
    expect(await policyClass('((NOT is_public) OR (score > 3))')).toEqual({ class: 'A', term: { or: [{ not: { truthy: 'is_public' } }, { compare: '>', left: { column: 'score' }, right: { constant: '3' } }] } })
    expect(await policyClass("((code)::text = 'x'::text)")).toEqual({ class: 'A', term: { compare: '=', left: { column: 'code', text: true }, right: { constant: `('x')::"text"` } } })
    expect(await policyClass('(auth.uid() = ANY (ARRAY[sender_id, receiver_id]))')).toEqual({
      class: 'A',
      term: { or: [{ compare: '=', left: { column: 'sender_id' }, right: { constant: '"auth"."uid"()' } }, { compare: '=', left: { column: 'receiver_id' }, right: { constant: '"auth"."uid"()' } }] },
    })
    expect(await policyClass('true')).toEqual({ class: 'A', term: { constant: 'true' } })
    expect(await policyClass(null)).toEqual({ class: 'A', term: { constant: 'true' } })
  })

  it('finds a policy that reads other rows', async () => {
    expect(await policyClass('(org_id IN ( SELECT members.org_id FROM public.members WHERE (members.user_id = auth.uid())))')).toEqual({ class: 'B', reason: 'reads other rows with IN (select ...)' })
    expect(await policyClass('(EXISTS ( SELECT 1 FROM public.members m WHERE (m.org_id = docs.org_id)))')).toEqual({ class: 'B', reason: 'reads other rows with EXISTS (...)' })
    expect(await policyClass('public.is_member(org_id)')).toEqual({ class: 'B', reason: 'calls the function public.is_member(), which may read other rows' })
  })

  it('finds a policy the change stream has no form of', async () => {
    expect(await policyClass('(owner_id = created_by)')).toEqual({ class: 'C', reason: 'compares two columns of the row' })
    expect(await policyClass("((data ->> 'visibility'::text) = 'public'::text)")).toEqual({ class: 'C', reason: 'compares an expression with =' })
    expect(await policyClass("(title ~~ 'public:%'::text)")).toEqual({ class: 'C', reason: 'uses the operator ~~' })
    expect(await policyClass('(published_at <= now())')).toEqual({ class: 'C', reason: 'compares an expression with <=' })
    expect(await policyClass("(status = current_setting('app.status'::text, true))")).toEqual({ class: 'C', reason: 'compares an expression with =' })
    expect(await policyClass('((score)::numeric = 1.5)')).toEqual({ class: 'C', reason: 'compares a column under a cast' })
  })
})
