-- protobase:additive
-- A question may ask for a photo, a file or a signature. A submission holds each as { file, name }, and its answer in a
-- column of its own, which the app reads as a file.
alter table forms.questions drop constraint questions_type_check;
alter table forms.questions add constraint questions_type_check
  check (type in ('text', 'long_text', 'number', 'yes_no', 'date', 'choice', 'photo', 'file', 'signature'));

alter table forms.answers add column file text;
alter table forms.answers drop constraint answers_check;
alter table forms.answers add constraint answers_check
  check (num_nonnulls(text_value, choice_value, number_value, boolean_value, date_value, file) = 1);
create index answers_file_idx on forms.answers (split_part(file, '?', 1));

create or replace function forms.answer_words(answers jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(value #>> '{}', ' ' order by key), '') from jsonb_each(answers) where jsonb_typeof(value) not in ('boolean', 'object')
$$;

-- Whether any answer is a file, so its page has room for them
alter table forms.submissions add column has_files boolean not null generated always as (jsonb_path_exists(answers, '$.*.file')) stored;

create or replace function forms.write_answers() returns trigger language plpgsql as $$
begin
  insert into forms.answers (organization_id, submission_id, template_id, question, label, answer, position, text_value, choice_value, number_value, boolean_value, date_value, file, submitted_at)
  select new.organization_id, new.id, new.template_id, asked.key, asked.label,
    case
      when asked.type = 'yes_no' then case when given.value::boolean then 'Yes' else 'No' end
      when asked.type in ('photo', 'file', 'signature') then new.answers -> asked.key ->> 'name'
      else given.value
    end,
    asked.position,
    case when asked.type in ('text', 'long_text') then given.value end,
    case when asked.type = 'choice' then given.value end,
    case when asked.type = 'number' then given.value::numeric end,
    case when asked.type = 'yes_no' then given.value::boolean end,
    case when asked.type = 'date' then given.value::date end,
    case when asked.type in ('photo', 'file', 'signature') then new.answers -> asked.key ->> 'file' end,
    new.submitted_at
  from forms.versions version
  cross join lateral rows from (jsonb_to_recordset(version.questions) as (key text, label text, type text)) with ordinality as asked (key, label, type, position)
  cross join lateral (select new.answers ->> asked.key as value) given
  where version.id = new.version_id and given.value is not null;
  return null;
end
$$;
