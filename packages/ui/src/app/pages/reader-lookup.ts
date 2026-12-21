import { useContext, useMemo } from 'react'
import { isReaderPath, readerConditionValues } from '@protobase/layout'
import { MetaContext } from '../../data/meta-context'

/**
 * What a condition's reader paths read, `@user.<name>` and `@session.<name>`, as `/meta` says them of the person
 * reading, for an evaluator that reads the record otherwise, such as an Action's disable or a field's change rules.
 * Any other path is `otherwise`'s.
 */
export const useReaderLookup = () => {
  // Outside the app, such as a block drawn alone, nobody reads: the reader paths read as for a visitor
  const reader = useContext(MetaContext)?.reader
  const values = useMemo(() => readerConditionValues(reader), [reader])
  return (path: string, otherwise: (path: string) => unknown) => (isReaderPath(path) ? values[path] : otherwise(path))
}
