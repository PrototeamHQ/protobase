import { FieldIssue, type PrepareContext, type RecordAddress } from '@protobase/schema'

const isRecord = (value: unknown): value is RecordAddress =>
  typeof value === 'object' && value !== null && typeof (value as RecordAddress).resource === 'string' && typeof (value as RecordAddress).key === 'string' && Object.keys(value).length === 2

/** How many records one filled-in form may be about, each of which is looked up. */
const most = 20

/** Refuses records its writer may not read, as if they were not there. */
export const checkReadable = async (records: readonly RecordAddress[], canRead: PrepareContext<unknown>['canRead']) => {
  for (const record of records) if (!(await canRead(record))) throw new FieldIssue('about', 'There is no such record')
}

/** The records a filled-in form is about, each of the resource its form is for and one its writer, someone signed in, may read. */
export const checkAbout = async (about: unknown, resource: string | null, { canRead, session }: Pick<PrepareContext<unknown>, 'canRead' | 'session'>): Promise<RecordAddress[]> => {
  const records = about ?? []
  if (!Array.isArray(records) || !records.every(isRecord)) throw new FieldIssue('about', 'Give the records as a list of { resource, key }')
  if (records.length > most) throw new FieldIssue('about', `A form is about ${most} records at most`)
  if (new Set(records.map(({ key }) => key)).size < records.length) throw new FieldIssue('about', 'A record is there twice')
  if (records.length > 0 && session.anonymous) throw new FieldIssue('about', 'Only people who sign in can fill in a form about a record')
  for (const record of records) {
    if (record.resource !== resource) throw new FieldIssue('about', resource === null ? 'This form is about no record' : `This form is about a record of ${resource}`)
  }
  await checkReadable(records, canRead)
  return records
}
