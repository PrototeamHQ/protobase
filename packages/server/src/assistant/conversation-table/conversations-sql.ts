/** The schema of the built-in assistant's own tables, named for what it holds. */
export const assistantSchema = 'assistant'

/** The records of every conversation, one row each, at its position in the conversation. */
export const recordsTable = `"${assistantSchema}"."conversation_records"`

// Step 1 of `assistantModule`: frozen once released, as every step is.
/**
 * The records table: the conversation's owner and id, the record's position in it, the record and when it was
 * appended. Its primary key orders a conversation's records and refuses a second record at one position. A record is
 * `json`, not `jsonb`, so the transcript keeps its keys in the order they were sent to the model.
 */
export const recordsTableSql = () => `create schema if not exists "${assistantSchema}";

create table if not exists ${recordsTable} (
  "owner" text not null,
  "conversation" text not null,
  "position" integer not null,
  "record" json not null,
  "created_at" timestamptz not null default now(),
  constraint "conversation_records_pkey" primary key ("owner", "conversation", "position")
);`
