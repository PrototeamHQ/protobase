import { useMemo, type ReactNode } from 'react'
import type { PublicForm } from '@protobase/client'
import { allowEverything, type MetaData } from '../data/meta-data'
import { MetaContext } from '../data/meta-context'
import { AppTexts } from '../app/pages/app-texts'

/** Gives the blocks of a form what `/meta` would say of its one resource, as the form's page opens without `/meta`. */
export const FormMeta = ({ form, children }: { form: PublicForm; children: ReactNode }) => {
  const meta = useMemo(
    (): MetaData => ({ etag: '', appName: '', resources: { [form.resource.name]: form.resource }, views: { [form.resource.name]: form.view }, pages: {}, permissions: { [form.resource.name]: allowEverything } }),
    [form],
  )
  return (
    <MetaContext.Provider value={meta}>
      <AppTexts.Provider value={form.texts}>{children}</AppTexts.Provider>
    </MetaContext.Provider>
  )
}
