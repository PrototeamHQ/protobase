import { Spinner } from '../primitives/spinner'
import { text } from './messages'

/** What a form's page shows while it loads. */
export const Opening = () => (
  <div className="flex h-full min-h-48 items-center justify-center gap-2 text-muted-foreground">
    <Spinner /> {text('loading')}
  </div>
)
