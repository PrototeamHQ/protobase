import { useEffect, useRef, useState } from 'react'

/**
 * A control held while its work runs, such as a save and the page's reading again after it: `hold` runs the work,
 * `holding` says at once whether any still runs, so a second press in the same turn is refused, and `held` says it to
 * draw. `gone` says the control left the page meanwhile, so its work reports to nobody.
 */
export const useHeld = () => {
  const [held, setHeld] = useState(false)
  const works = useRef(0)
  const left = useRef(false)
  useEffect(() => {
    left.current = false
    return () => {
      left.current = true
    }
  }, [])
  const hold = async <T,>(work: () => Promise<T>) => {
    works.current += 1
    setHeld(true)
    try {
      return await work()
    } finally {
      works.current -= 1
      if (works.current === 0) setHeld(false)
    }
  }
  return { held, holding: () => works.current > 0, hold, gone: () => left.current }
}
