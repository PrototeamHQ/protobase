import type { FieldModel, ResourceModel } from '../model'

// A reader field is worked out after the read, so the read cannot filter, sort or join by it, nor link or download it yet.
const unsupportedTypes = ['file', 'relation']

const fieldProblems = (model: ResourceModel, field: FieldModel) => {
  const reads = field.reader!.reads
  const own = { ...model.fields, ...model.lookups }
  return [
    ...(Object.hasOwn(own, field.name) ? ['has the name of a field of the resource'] : []),
    ...(reads.length === 0 ? ['reads no field'] : []),
    ...reads.filter((name) => own[name]?.sensitive).map((name) => `reads "${name}", which is sensitive, so no read carries it`),
    // Reads never carry a sensitive field, and a reader field is only ever read
    ...(field.sensitive ? ['is sensitive, which a reader field cannot be: give it a read rule with .access({ read }) instead'] : []),
    ...(unsupportedTypes.includes(field.type) ? [`is a ${field.type} field, which a reader field cannot be (not implemented)`] : []),
    ...(field.filterable || field.sortable ? ['is filterable or sortable, which a reader field cannot be yet (not implemented)'] : []),
  ].map((problem) => `reader field "${field.name}" ${problem}`)
}

/** What is wrong with the resource's reader fields; empty when nothing is. */
export const readerProblems = (model: ResourceModel): string[] => Object.values(model.readers ?? {}).flatMap((field) => fieldProblems(model, field))
