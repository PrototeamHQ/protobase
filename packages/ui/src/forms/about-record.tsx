import type { FormAbout } from '@protobase/client'
import { appPath } from '@protobase/schema'
import { Link } from '../app/router'

/** A link to the record a form is filled in about, in the words of `label`. */
export const AboutRecord = ({ about: { resource, key }, label }: { about: FormAbout; label: string }) => (
  <Link to={appPath({ kind: 'record', resource, key })} className="text-primary-text hover:underline">
    {label}
  </Link>
)
