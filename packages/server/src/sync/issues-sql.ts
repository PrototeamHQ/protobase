/** The version of the view `syncIssuesSql` writes, which its comment carries. Version 2 has the changes made here too. */
export const syncIssuesVersion = 2

/**
 * What waits for a person: the resources whose reads fail, the rows that could not be taken, and the changes made here
 * that the source changed too or did not take. A later version only adds columns at the end, as `create or replace` asks.
 */
export const syncIssuesSql = `create or replace view "sync"."issues" as
  select 'stopped:' || "resource" as "id", "resource", 'stopped' as "kind", null::text as "remote_key", string_agg(distinct "error", E'\\n') as "reason", min("failed_at") as "opened_at",
    null::text as "record_key", null::text as "field", null::jsonb as "old_value", null::jsonb as "new_value", null::jsonb as "source_value", null::text as "changed_by", null::timestamptz as "changed_at", null::text as "source_by", null::timestamptz as "source_at"
  from "sync"."reads" where "failed_at" is not null group by "resource"
  union all select 'row:' || "resource" || ':' || "remote_key", "resource", 'not_taken', "remote_key", "problem", "at", null, null, null, null, null, null, null, null, null from "sync"."problems"
  union all select 'change:' || p."id"::text, p."resource", coalesce(p."refusal", 'conflict'), null, p."error", p."opened_at", p."key", p."field", p."old_value", p."new_value", coalesce(p."source_value", p."old_value"), p."actor", p."changed_at", coalesce(s."name", s."email", p."source_by"), p."source_at"
  from "sync"."pending" p left join "sync"."resources" r on r."resource" = p."resource" left join "sync"."people" s on s."source" = r."source" and s."id" = p."source_by" where p."state" in ('conflict', 'failed');

comment on view "sync"."issues" is 'Protobase sync ${syncIssuesVersion}'`
