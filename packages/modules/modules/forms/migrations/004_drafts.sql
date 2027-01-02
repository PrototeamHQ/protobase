-- protobase:additive
-- A form may be saved unfinished, as a draft only its maker sees, and a signed one stays as it was sent.
alter table forms.submissions add column status text not null default 'submitted' check (status in ('draft', 'submitted'));
-- Whether it was sent with a signature
alter table forms.submissions add column locked boolean not null default false;
update forms.submissions sent set locked = true from forms.versions version
  where version.id = sent.version_id and exists (select from jsonb_array_elements(version.questions) asked where asked ->> 'type' = 'signature' and sent.answers ? (asked ->> 'key'));
alter table forms.submissions add column updated_at timestamptz not null default now();
update forms.submissions set updated_at = submitted_at;

-- A draft was not sent yet
alter table forms.submissions alter column submitted_at drop not null;
alter table forms.submissions add constraint submissions_sent_check check ((status = 'submitted') = (submitted_at is not null));
alter table forms.answers alter column submitted_at drop not null;
-- Its maker reads the answers of a draft by their having none
create index answers_submitted_idx on forms.answers (organization_id, submitted_at);
create index submissions_status_idx on forms.submissions (organization_id, status, submitted_at);

-- Its answers as rows again, each time it is saved
create function forms.clear_answers() returns trigger language plpgsql as $$
begin
  delete from forms.answers where submission_id = new.id;
  return null;
end
$$;
create trigger clear_answers after update of answers, submitted_at on forms.submissions
  for each row execute function forms.clear_answers();
-- Fires after clear_answers, as triggers of one event fire in the order of their names
create trigger write_changed_answers after update of answers, submitted_at on forms.submissions
  for each row execute function forms.write_answers();
