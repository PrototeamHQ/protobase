-- protobase:id 5a24d17c-0888-495f-8eee-44bef13ccea4
-- protobase:version 0.14.2
-- protobase:steps auth=7 two_factor=1 passkeys=2 sign_in_policy=1 staff_sign_in=2 organizations=3
-- protobase:modules {"jobs":{"lastStep":1,"replaceables":{"functions":5}},"limits":{"lastStep":2,"replaceables":{}}}
-- protobase:model 3f5fe4b6766906d509450ccfae08b89c8ec86574843acd93f1d5fa4038d195de
-- protobase:organizations ever-on
-- Written by `protobase migration` from the config and protobase.snapshot.json; applied with the project's other migrations.

-- The auth schema changes this version of Protobase needs.
-- auth 7 token_revocations: The token revocations, and the triggers that write them as sessions end and users change.
do $step$ begin
if not exists (select from "auth"."auth_steps" where "module" = 'auth' and "step" = 7 and "target" = 'auth') then
execute $statement$create table "auth"."token_revocation" (
  id bigint generated always as identity primary key,
  "user_id" text not null,
  "session_id" text,
  "revoked_at" timestamptz not null
)$statement$;
execute $statement$create index "token_revocation_user_id_idx" on "auth"."token_revocation" ("user_id", id)$statement$;
execute $statement$create index "token_revocation_revoked_at_idx" on "auth"."token_revocation" ("revoked_at")$statement$;
execute $statement$create function "auth"."token_revocation_session_ended"() returns trigger language plpgsql as $$
begin
  if exists (select ended."user_id"::text, ended.id::text, pg_catalog.clock_timestamp() from ended) then
    perform pg_catalog.pg_advisory_xact_lock('"auth"."token_revocation"'::regclass::oid::bigint);
    insert into "auth"."token_revocation" ("user_id", "session_id", "revoked_at") select ended."user_id"::text, ended.id::text, pg_catalog.clock_timestamp() from ended;
  end if;
  delete from "auth"."token_revocation" where "revoked_at" < pg_catalog.clock_timestamp() - interval '86700 seconds';
  return null;
end
$$$statement$;
execute $statement$create trigger "token_revocation_session_ended" after delete on "auth"."session" referencing old table as ended for each statement execute function "auth"."token_revocation_session_ended"()$statement$;
execute $statement$create function "auth"."token_revocation_user_changed"() returns trigger language plpgsql as $$
begin
  if exists (select changed.id::text, null, pg_catalog.clock_timestamp() from was join changed on changed.id = was.id
    where was."role" is distinct from changed."role" or was."banned" is distinct from changed."banned" or was."ban_expires" is distinct from changed."ban_expires") then
    perform pg_catalog.pg_advisory_xact_lock('"auth"."token_revocation"'::regclass::oid::bigint);
    insert into "auth"."token_revocation" ("user_id", "session_id", "revoked_at") select changed.id::text, null, pg_catalog.clock_timestamp() from was join changed on changed.id = was.id
    where was."role" is distinct from changed."role" or was."banned" is distinct from changed."banned" or was."ban_expires" is distinct from changed."ban_expires";
  end if;
  delete from "auth"."token_revocation" where "revoked_at" < pg_catalog.clock_timestamp() - interval '86700 seconds';
  return null;
end
$$$statement$;
execute $statement$create trigger "token_revocation_user_changed" after update on "auth"."user" referencing old table as was new table as changed for each statement execute function "auth"."token_revocation_user_changed"()$statement$;
execute $statement$create function "auth"."token_revocation_users_deleted"() returns trigger language plpgsql as $$
begin
  if exists (select gone.id::text, null, pg_catalog.clock_timestamp() from gone) then
    perform pg_catalog.pg_advisory_xact_lock('"auth"."token_revocation"'::regclass::oid::bigint);
    insert into "auth"."token_revocation" ("user_id", "session_id", "revoked_at") select gone.id::text, null, pg_catalog.clock_timestamp() from gone;
  end if;
  delete from "auth"."token_revocation" where "revoked_at" < pg_catalog.clock_timestamp() - interval '86700 seconds';
  return null;
end
$$$statement$;
execute $statement$create trigger "token_revocation_users_deleted" after delete on "auth"."user" referencing old table as gone for each statement execute function "auth"."token_revocation_users_deleted"()$statement$;
execute $statement$insert into "auth"."auth_steps" ("module", "step", "target", "applied_at") values ('auth', 7, 'auth', now())$statement$;
end if;
end $step$;

-- auth 7 token_revocations, on the tables of organizations: The token revocations, and the triggers that write them as sessions end and users change.
do $step$ begin
if not exists (select from "auth"."auth_steps" where "module" = 'auth' and "step" = 7 and "target" = 'organizations') then
execute $statement$create or replace function "auth"."token_revocation_members_moved"() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if exists (select once.id, null::text, pg_catalog.clock_timestamp() from (select distinct added."user_id"::text from added) as once (id)) then
    perform pg_catalog.pg_advisory_xact_lock('"auth"."token_revocation"'::regclass::oid::bigint);
    insert into "auth"."token_revocation" ("user_id", "session_id", "revoked_at") select once.id, null::text, pg_catalog.clock_timestamp() from (select distinct added."user_id"::text from added) as once (id);
  end if;
  elsif tg_op = 'DELETE' then
    if exists (select once.id, null::text, pg_catalog.clock_timestamp() from (select distinct removed."user_id"::text from removed) as once (id)) then
    perform pg_catalog.pg_advisory_xact_lock('"auth"."token_revocation"'::regclass::oid::bigint);
    insert into "auth"."token_revocation" ("user_id", "session_id", "revoked_at") select once.id, null::text, pg_catalog.clock_timestamp() from (select distinct removed."user_id"::text from removed) as once (id);
  end if;
  else
    if exists (select once.id, null::text, pg_catalog.clock_timestamp() from (select distinct moved.id from removed join added on added.id = removed.id
      cross join lateral (values (removed."user_id"::text), (added."user_id"::text)) as moved (id)
      where removed."organization_id" is distinct from added."organization_id" or removed."user_id" is distinct from added."user_id" or removed."role" is distinct from added."role" or removed."app_roles" is distinct from added."app_roles") as once (id)) then
    perform pg_catalog.pg_advisory_xact_lock('"auth"."token_revocation"'::regclass::oid::bigint);
    insert into "auth"."token_revocation" ("user_id", "session_id", "revoked_at") select once.id, null::text, pg_catalog.clock_timestamp() from (select distinct moved.id from removed join added on added.id = removed.id
      cross join lateral (values (removed."user_id"::text), (added."user_id"::text)) as moved (id)
      where removed."organization_id" is distinct from added."organization_id" or removed."user_id" is distinct from added."user_id" or removed."role" is distinct from added."role" or removed."app_roles" is distinct from added."app_roles") as once (id);
  end if;
  end if;
  delete from "auth"."token_revocation" where "revoked_at" < pg_catalog.clock_timestamp() - interval '86700 seconds';
  return null;
end
$$$statement$;
execute $statement$drop trigger if exists "token_revocation_members_added" on "auth"."member"$statement$;
execute $statement$drop trigger if exists "token_revocation_members_removed" on "auth"."member"$statement$;
execute $statement$drop trigger if exists "token_revocation_members_changed" on "auth"."member"$statement$;
execute $statement$create trigger "token_revocation_members_added" after insert on "auth"."member" referencing new table as added for each statement execute function "auth"."token_revocation_members_moved"()$statement$;
execute $statement$create trigger "token_revocation_members_removed" after delete on "auth"."member" referencing old table as removed for each statement execute function "auth"."token_revocation_members_moved"()$statement$;
execute $statement$create trigger "token_revocation_members_changed" after update on "auth"."member" referencing old table as removed new table as added for each statement execute function "auth"."token_revocation_members_moved"()$statement$;
execute $statement$insert into "auth"."auth_steps" ("module", "step", "target", "applied_at") values ('auth', 7, 'organizations', now())$statement$;
end if;
end $step$;

-- protobase:record 5a24d17c-0888-495f-8eee-44bef13ccea4
-- The row that records this migration as applied, which the server reads at startup.
create schema if not exists migrations;
create table if not exists migrations.history (
  id text primary key,
  number integer,
  name text not null,
  protobase_version text not null,
  model jsonb not null,
  model_hash text not null,
  physical jsonb not null,
  additive boolean,
  sql_hash text,
  applied_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz
);
create index if not exists history_applied_at on migrations.history (applied_at);
insert into migrations.history (id, number, name, protobase_version, model, model_hash, physical, additive, sql_hash, completed_at) values ('5a24d17c-0888-495f-8eee-44bef13ccea4', 43, '043_auth', '0.14.2', '{"auth":{"schema":"auth","ids":"text","userKeyTable":null,"userMetadata":null,"scopedTablesCarryOrganization":true,"modules":{"auth":{"lastStep":7,"tables":{"user":{"name":"user","scope":"global","columns":{"name":"name","email":"email","email_verified":"email_verified","image":"image","created_at":"created_at","updated_at":"updated_at","role":"role","banned":"banned","ban_reason":"ban_reason","ban_expires":"ban_expires","last_role":"last_role","email_confirmed_at":"email_confirmed_at","two_factor_enabled":"two_factor_enabled","last_organization_id":"last_organization_id"},"indexes":{"user_active_admin_idx":"user_active_admin_idx","user_created_at_id_idx":"user_created_at_id_idx","user_name_id_idx":"user_name_id_idx","user_name_trgm_idx":"user_name_trgm_idx"}},"session":{"name":"session","scope":"global","columns":{"expires_at":"expires_at","token":"token","created_at":"created_at","updated_at":"updated_at","ip_address":"ip_address","user_agent":"user_agent","user_id":"user_id","impersonated_by":"impersonated_by","active_role":"active_role","active_organization_id":"active_organization_id"},"indexes":{"session_user_id_idx":"session_user_id_idx"}},"account":{"name":"account","scope":"global","columns":{"account_id":"account_id","provider_id":"provider_id","user_id":"user_id","access_token":"access_token","refresh_token":"refresh_token","id_token":"id_token","access_token_expires_at":"access_token_expires_at","refresh_token_expires_at":"refresh_token_expires_at","scope":"scope","password":"password","created_at":"created_at","updated_at":"updated_at","single_subject_user_id":"single_subject_user_id"},"indexes":{"account_user_id_idx":"account_user_id_idx","account_provider_id_account_id_uidx":"account_provider_id_account_id_uidx","account_provider_id_single_subject_user_id_uidx":"account_provider_id_single_subject_user_id_uidx"}},"verification":{"name":"verification","scope":"global","columns":{"identifier":"identifier","value":"value","expires_at":"expires_at","created_at":"created_at","updated_at":"updated_at"},"indexes":{"verification_identifier_idx":"verification_identifier_idx","verification_identifier_pattern_idx":"verification_identifier_pattern_idx"}},"jwks":{"name":"jwks","scope":"global","columns":{"public_key":"public_key","private_key":"private_key","created_at":"created_at","expires_at":"expires_at","alg":"alg","crv":"crv"},"indexes":{}},"token_revocation":{"name":"token_revocation","scope":"global","columns":{"user_id":"user_id","session_id":"session_id","revoked_at":"revoked_at"},"indexes":{"token_revocation_user_id_idx":"token_revocation_user_id_idx","token_revocation_revoked_at_idx":"token_revocation_revoked_at_idx"}},"auth_steps":{"name":"auth_steps","scope":"global","columns":{"module":"module","step":"step","target":"target","applied_at":"applied_at"},"indexes":{}}}},"two_factor":{"lastStep":1,"tables":{"two_factor":{"name":"two_factor","scope":"global","columns":{"secret":"secret","backup_codes":"backup_codes","user_id":"user_id","verified":"verified","failed_verification_count":"failed_verification_count","locked_until":"locked_until"},"indexes":{"two_factor_secret_idx":"two_factor_secret_idx","two_factor_user_id_idx":"two_factor_user_id_idx"}}}},"passkeys":{"lastStep":2,"tables":{"passkey":{"name":"passkey","scope":"global","columns":{"name":"name","public_key":"public_key","user_id":"user_id","credential_id":"credential_id","counter":"counter","device_type":"device_type","backed_up":"backed_up","transports":"transports","created_at":"created_at","aaguid":"aaguid","rp_id":"rp_id"},"indexes":{"passkey_user_id_idx":"passkey_user_id_idx","passkey_credential_id_idx":"passkey_credential_id_idx","passkey_rp_id_idx":"passkey_rp_id_idx"}}}},"sign_in_policy":{"lastStep":1,"tables":{"sign_in_policy":{"name":"sign_in_policy","scope":"global","columns":{"password":"password","email_code":"email_code","passkey":"passkey","two_factor":"two_factor","staff_access":"staff_access","platform_sign_in":"platform_sign_in","created_at":"created_at","created_by":"created_by"},"indexes":{}}}},"staff_sign_in":{"lastStep":2,"tables":{"staff_sign_in":{"name":"staff_sign_in","scope":"global","columns":{"user_id":"user_id","user_email":"user_email","staff":"staff","staff_name":"staff_name","staff_subject":"staff_subject","issuer":"issuer","reason":"reason","session_id":"session_id","started_at":"started_at","expires_at":"expires_at","ended_at":"ended_at"},"indexes":{"staff_sign_in_session_id_idx":"staff_sign_in_session_id_idx","staff_sign_in_started_at_idx":"staff_sign_in_started_at_idx"}}}},"organizations":{"lastStep":3,"tables":{"organization":{"name":"organization","scope":"global","columns":{"name":"name","slug":"slug","logo":"logo","created_at":"created_at","metadata":"metadata"},"indexes":{"organization_created_at_id_idx":"organization_created_at_id_idx"}},"member":{"name":"member","scope":"organization","columns":{"organization_id":"organization_id","user_id":"user_id","role":"role","created_at":"created_at","app_roles":"app_roles"},"indexes":{"member_organization_id_idx":"member_organization_id_idx","member_user_id_idx":"member_user_id_idx"}},"invitation":{"name":"invitation","scope":"organization","columns":{"organization_id":"organization_id","email":"email","role":"role","status":"status","expires_at":"expires_at","created_at":"created_at","inviter_id":"inviter_id","app_roles":"app_roles"},"indexes":{"invitation_organization_id_idx":"invitation_organization_id_idx","invitation_email_idx":"invitation_email_idx"}}}}}},"modules":{"jobs":{"lastStep":1,"replaceables":{"functions":5}},"limits":{"lastStep":2,"replaceables":{}}}}'::jsonb, '3f5fe4b6766906d509450ccfae08b89c8ec86574843acd93f1d5fa4038d195de', '{"auth":["auth","auth.account","auth.account.access_token","auth.account.access_token_expires_at","auth.account.account_id","auth.account.created_at","auth.account.id","auth.account.id_token","auth.account.password","auth.account.provider_id","auth.account.refresh_token","auth.account.refresh_token_expires_at","auth.account.scope","auth.account.single_subject_user_id","auth.account.updated_at","auth.account.user_id","auth.account_provider_id_account_id_uidx","auth.account_provider_id_single_subject_user_id_uidx","auth.account_user_id_idx","auth.auth_steps","auth.auth_steps.applied_at","auth.auth_steps.id","auth.auth_steps.module","auth.auth_steps.step","auth.auth_steps.target","auth.invitation","auth.invitation.app_roles","auth.invitation.created_at","auth.invitation.email","auth.invitation.expires_at","auth.invitation.id","auth.invitation.inviter_id","auth.invitation.organization_id","auth.invitation.role","auth.invitation.status","auth.invitation_email_idx","auth.invitation_organization_id_idx","auth.jwks","auth.jwks.alg","auth.jwks.created_at","auth.jwks.crv","auth.jwks.expires_at","auth.jwks.id","auth.jwks.private_key","auth.jwks.public_key","auth.member","auth.member.app_roles","auth.member.created_at","auth.member.id","auth.member.organization_id","auth.member.role","auth.member.user_id","auth.member_organization_id_idx","auth.member_user_id_idx","auth.organization","auth.organization.created_at","auth.organization.id","auth.organization.logo","auth.organization.metadata","auth.organization.name","auth.organization.slug","auth.organization_created_at_id_idx","auth.passkey","auth.passkey.aaguid","auth.passkey.backed_up","auth.passkey.counter","auth.passkey.created_at","auth.passkey.credential_id","auth.passkey.device_type","auth.passkey.id","auth.passkey.name","auth.passkey.public_key","auth.passkey.rp_id","auth.passkey.transports","auth.passkey.user_id","auth.passkey_credential_id_idx","auth.passkey_rp_id_idx","auth.passkey_user_id_idx","auth.session","auth.session.active_organization_id","auth.session.active_role","auth.session.created_at","auth.session.expires_at","auth.session.id","auth.session.impersonated_by","auth.session.ip_address","auth.session.token","auth.session.updated_at","auth.session.user_agent","auth.session.user_id","auth.session_user_id_idx","auth.sign_in_policy","auth.sign_in_policy.created_at","auth.sign_in_policy.created_by","auth.sign_in_policy.email_code","auth.sign_in_policy.id","auth.sign_in_policy.passkey","auth.sign_in_policy.password","auth.sign_in_policy.platform_sign_in","auth.sign_in_policy.staff_access","auth.sign_in_policy.two_factor","auth.staff_sign_in","auth.staff_sign_in.ended_at","auth.staff_sign_in.expires_at","auth.staff_sign_in.id","auth.staff_sign_in.issuer","auth.staff_sign_in.reason","auth.staff_sign_in.session_id","auth.staff_sign_in.staff","auth.staff_sign_in.staff_name","auth.staff_sign_in.staff_subject","auth.staff_sign_in.started_at","auth.staff_sign_in.user_email","auth.staff_sign_in.user_id","auth.staff_sign_in_session_id_idx","auth.staff_sign_in_started_at_idx","auth.token_revocation","auth.token_revocation.id","auth.token_revocation.revoked_at","auth.token_revocation.session_id","auth.token_revocation.user_id","auth.token_revocation_revoked_at_idx","auth.token_revocation_user_id_idx","auth.two_factor","auth.two_factor.backup_codes","auth.two_factor.failed_verification_count","auth.two_factor.id","auth.two_factor.locked_until","auth.two_factor.secret","auth.two_factor.user_id","auth.two_factor.verified","auth.two_factor_secret_idx","auth.two_factor_user_id_idx","auth.user","auth.user.ban_expires","auth.user.ban_reason","auth.user.banned","auth.user.created_at","auth.user.email","auth.user.email_confirmed_at","auth.user.email_verified","auth.user.id","auth.user.image","auth.user.last_organization_id","auth.user.last_role","auth.user.name","auth.user.role","auth.user.two_factor_enabled","auth.user.updated_at","auth.user_active_admin_idx","auth.user_created_at_id_idx","auth.user_name_id_idx","auth.user_name_trgm_idx","auth.verification","auth.verification.created_at","auth.verification.expires_at","auth.verification.id","auth.verification.identifier","auth.verification.updated_at","auth.verification.value","auth.verification_identifier_idx","auth.verification_identifier_pattern_idx"]}'::jsonb, true, '55872046adec0da0d5089c0f32fd662e8b07baeebc732d8a77779b9ebe037bf1', clock_timestamp());
