import type { AnchorHTMLAttributes } from 'react'
import type { KeyValue } from '@protobase/schema'
import { AppLink } from '../use-app-address'

/** A link to the page of `resource`'s record `recordKey`, through the app's addresses, so no caller writes a path. */
export const RecordLink = ({ resource, recordKey, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { resource: string; recordKey: KeyValue | readonly KeyValue[] }) => (
  <AppLink to={{ kind: 'record', resource, key: recordKey }} {...rest} />
)
