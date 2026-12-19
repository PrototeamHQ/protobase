/** The append-only table of people's consent choices, in a schema of its own. */
export const consentRecordsTable = '"consent"."records"'

/** An index for each read: a person's latest choice, and the choices made under one consent id before sign-up. */
export const consentIndexes = [
  ['records_user', '"user_id", "id"'],
  ['records_consent_id', '"consent_id", "id"'],
] as const

// Step 1 of `consentModule`: frozen once released, as every step is.
/**
 * A row per choice, never changed or removed, so it proves what someone agreed to and when: who made it (the
 * browser's consent id, and the user once known), the purposes accepted and rejected, the notice's revision, the
 * times the banner gave, when the server recorded it and where it came from. The database refuses every update,
 * delete and truncate, the app's owner included, and no role but the owner may write it otherwise.
 */
export const consentRecordsSql = () => `create schema if not exists "consent";
create table if not exists ${consentRecordsTable} (
  "id" bigint generated always as identity primary key,
  "consent_id" text not null,
  "user_id" text,
  "accept_type" text not null check ("accept_type" in ('all', 'necessary', 'custom')),
  "accepted" text[] not null,
  "rejected" text[] not null,
  "revision" integer not null,
  "given_at" timestamptz not null,
  "last_given_at" timestamptz not null,
  "recorded_at" timestamptz not null default now(),
  "source" text not null
);
${consentIndexes.map(([name, columns]) => `create index if not exists "${name}" on ${consentRecordsTable} (${columns})`).join(';\n')};
create or replace function "consent"."refuse_change"() returns trigger language plpgsql as $$
begin
  raise exception 'consent records are append-only: % is refused', tg_op using errcode = 'insufficient_privilege';
end
$$;
create or replace trigger "records_append_only" before update or delete on ${consentRecordsTable} for each row execute function "consent"."refuse_change"();
create or replace trigger "records_no_truncate" before truncate on ${consentRecordsTable} for each statement execute function "consent"."refuse_change"();
revoke all on ${consentRecordsTable} from public;`
