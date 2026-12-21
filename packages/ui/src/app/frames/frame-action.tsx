import { useCallback, useEffect, useRef, useState } from 'react'
import { ActionPrompt, asksFirst, isDanger } from '../pages/action-prompt'
import type { LayoutRecord } from '../pages/record-scope'
import { useRunAction } from '../pages/use-run-action'
import type { FrameActionOutcome } from './frame-requests'
import type { FlowAnswers } from '../dialogs/flow-steps'

/** An action a frame asked to run, on `on`, waiting for how it went. */
export type PendingFrameAction = { name: string; on: LayoutRecord; done: (outcome: FrameActionOutcome) => void }

/**
 * Runs an action a frame asked for, as its button would on the same record: refused when the caller's view has no
 * such action or it cannot run on the record, asking first when it has a confirm, inputs or a dialog, and telling
 * the person how it went. `done` hears whether it ran.
 */
export const FrameAction = ({ pending }: { pending: PendingFrameAction }) => {
  const { name, on } = pending
  const ran = useRef(false)
  // The frame hears once how it went
  const answered = useRef(false)
  const done = useCallback(
    (outcome: FrameActionOutcome) => {
      if (answered.current) return
      answered.current = true
      pending.done(outcome)
    },
    [pending],
  )
  const action = useRunAction(on.model.name, name, on, () => {
    ran.current = true
  })
  const [asking, setAsking] = useState(false)
  // What the flow's leading calls answered, which its dialog goes on from, `@data.<name>` among them
  const [led, setLed] = useState<FlowAnswers>()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    if (!action.action || action.blocked) return done({ ok: false, problem: action.blocked ?? `"${name}" is not an action here` })
    if (asksFirst(action.action)) {
      void action.lead().then((answers) => {
        if (!answers) return done({ ok: false, problem: `"${name}" did not run` })
        setLed(answers)
        setAsking(true)
      })
      return
    }
    // A link only moves the page, which its run does
    void action.run().then(() => done({ ok: ran.current || action.action?.run?.kind === 'link' }))
  }, [action, done, name])

  if (!asking || !action.action) return null
  const finish = (ok: boolean) => {
    setAsking(false)
    done({ ok })
  }
  return (
    <ActionPrompt
      action={action.action}
      label={action.action.label}
      danger={isDanger(action.action)}
      records={[on.record]}
      scope={on}
      {...(led && { led })}
      onCancel={() => finish(false)}
      onConfirm={() => {
        setAsking(false)
        void action.run().then(() => done({ ok: ran.current }))
      }}
      onSubmit={async (values) => {
        await action.submit(values)
        finish(ran.current)
      }}
      onFlow={(calls, answers, last) => action.submitFlow(action.action!, calls, answers, last)}
      onDone={() => finish(ran.current)}
    />
  )
}
