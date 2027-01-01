import { useMutation } from '@tanstack/react-query'
import { useClient } from '../data/api-provider'
import { humanize } from '../live/naming'
import { ScanButton } from '../scan/scan-button'
import { text } from '../scan/messages'
import { choicesFilter } from './relation-choices'
import { RelationPicker, type RelationPickerProps } from './relation-picker'
import { scannedFilter } from './scanned-filter'
import { useRelationNames } from './use-relation-names'

/** `by` is the field of the records it picks that holds the code. */
export type RelationScanProps = RelationPickerProps & { by: string }

/**
 * A relation's picker with a button that scans a code and chooses, of the records the picker offers, the one whose field
 * `by` holds it. When none does, or several do, it says so and leaves the choice to the picker.
 */
export const RelationScan = ({ by, ...picker }: RelationScanProps) => {
  const { target, view, choices, can, form = () => undefined, onChange } = picker
  const client = useClient()
  const { keyField, titleFields, nameOf } = useRelationNames(target, view)
  const narrowed = choicesFilter(choices, form)
  const find = useMutation({
    // Two are enough to know that several have it
    mutationFn: async (code: string) => (await client.list(target.name, { filter: scannedFilter(by, code, narrowed.filter), fields: [...new Set(titleFields)], pageSize: 2, can })).items,
  })
  // As options of this call, not of the mutation: a choice made by hand or leaving the form drops it while it is on its way
  const scanned = (code: string) =>
    find.mutate(code, {
      onSuccess: ([item, other]) => {
        if (item && !other) onChange(String(item[keyField]), nameOf(item))
      },
    })
  const problem = find.isError ? 'notLookedUp' : find.data?.length === 0 ? 'noRecord' : find.data && find.data.length > 1 ? 'severalRecords' : undefined
  // A choice made by hand goes over the scan, its problem too
  const choose = (key: string, label: string) => {
    find.reset()
    onChange(key, label)
  }
  return (
    <div>
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <RelationPicker {...picker} onChange={choose} />
        </div>
        <ScanButton onCode={scanned} disabled={narrowed.waiting || find.isPending} />
      </div>
      {problem && (
        <p role="alert" className="mt-1 text-danger-text">
          {text(problem, { code: find.variables ?? '', singular: view?.names?.singular ?? humanize(target.name), plural: view?.names?.plural ?? humanize(target.name) })}
        </p>
      )}
    </div>
  )
}
