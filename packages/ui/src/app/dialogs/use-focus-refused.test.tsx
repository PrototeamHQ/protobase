// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { useFocusRefused } from './use-focus-refused'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

// A check that refuses while the same update draws the form anew, as a dialog's next step does
const Steps = () => {
  const [step, setStep] = useState(0)
  const focusRefused = useFocusRefused()
  const check = () => {
    focusRefused(() => document.getElementById('form'))
    setStep(1)
  }
  return (
    <>
      <form key={step} id="form">
        <input name={`right-${step}`} />
        <input name={`refused-${step}`} aria-invalid={step === 1} />
      </form>
      <button onClick={check}>Check</button>
    </>
  )
}

it('focuses the refused input of the form on screen when the same update drew it anew', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(async () => root.render(<Steps />))
  await act(async () => host.querySelector('button')!.click())
  expect(document.activeElement).toBe(host.querySelector('[name="refused-1"]'))
  await act(async () => root.unmount())
  host.remove()
})
