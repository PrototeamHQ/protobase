-- protobase:additive
-- Every read keeps to one organization, so each table has an index leading with it, in the order its list takes.

create index direct_messages_organization on public.direct_messages (organization_id, created_at);
create index messages_organization on public.messages (organization_id, id);
create index reactions_organization on public.reactions (organization_id, id);
create index read_positions_organization on public.read_positions (organization_id, id);
create index attachments_organization on public.attachments (organization_id, id);
