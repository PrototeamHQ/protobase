import { useRef, type ReactNode } from 'react'
import { cn } from '../lib/cn'
import { addedCode } from './added-code'
import { ScanButton } from './scan-button'

export type WithScanProps = {
  /** Without it, the input stands alone. */
  on: boolean
  /** What the input holds. */
  value: unknown
  /** The input takes several lines: each code goes on one of its own, and the camera stays open for the next. */
  lines: boolean
  disabled?: boolean
  onScan: (value: string) => void
  /** The input. */
  children: ReactNode
}

/** A text input with a button beside it that fills it from a barcode or QR code. */
export const WithScan = ({ on, value, lines, disabled, onScan, children }: WithScanProps) => {
  // Two codes of one picture come before the input draws again with the first
  const latest = useRef(value)
  latest.current = value
  if (!on) return children
  const scanned = (code: string) => {
    const next = addedCode(latest.current, code, lines)
    latest.current = next
    onScan(next)
  }
  return (
    <div className={cn('flex gap-1', lines ? 'items-start' : 'items-center')}>
      <div className="min-w-0 flex-1">{children}</div>
      <ScanButton onCode={scanned} several={lines} disabled={disabled} />
    </div>
  )
}
