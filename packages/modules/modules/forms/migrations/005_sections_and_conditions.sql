-- protobase:additive
-- A form may have headings over its questions, and a question or a section may show only for some answers to one above it.
alter table forms.questions drop constraint questions_type_check;
alter table forms.questions add constraint questions_type_check
  check (type in ('text', 'long_text', 'number', 'yes_no', 'date', 'choice', 'photo', 'file', 'signature', 'section'));

alter table forms.questions add constraint questions_id_template_key unique (id, template_id);
alter table forms.questions add column shown_if_id bigint;
-- One answer per line.
alter table forms.questions add column shown_answers text;
alter table forms.questions add constraint questions_shown_check check ((shown_if_id is null) = (shown_answers is null));
alter table forms.questions add constraint questions_shown_if_fkey foreign key (shown_if_id, template_id) references forms.questions (id, template_id);
create index questions_shown_if_idx on forms.questions (shown_if_id);
create index questions_type_idx on forms.questions (organization_id, template_id, type);
