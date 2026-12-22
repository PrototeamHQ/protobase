import type { InputHTMLAttributes } from 'react'
import { cn } from '../lib/cn'

/** The browser's own file picker, its button drawn as the app's buttons are: tall enough to tap on a phone. */
export const FileInput = ({ className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) => (
  <input
    type="file"
    className={cn('file:mr-3 file:h-8 file:rounded-md file:border file:border-border-strong file:bg-background file:px-3 file:font-medium file:text-foreground max-sm:file:min-h-11', className)}
    {...props}
  />
)
