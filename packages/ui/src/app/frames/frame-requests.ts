import { isApiError } from '@protobase/client'
import type { FrameSpec } from '@protobase/layout'
import type { FrameDestination, FrameRequest } from '@protobase/frame/protocol'
import type { HostSend } from './frame-session'

/** How an action a frame asked for went. */
export type FrameActionOutcome = { ok: boolean; problem?: string }

/** The action a frame asked to run, on the record around it, or on the row `key` of its read `read` or of its list. */
export type FrameActionRequest = { name: string; read?: string; key?: string }

/** What the host does with what a frame asks: each handler for one kind of request. */
export type FrameHandlers = {
  height: (height: number) => void
  form?: { set: (value: unknown) => void; validity: (valid: boolean, message?: string) => void }
  action: (request: FrameActionRequest) => Promise<FrameActionOutcome>
  /** Follows a destination; false when it cannot be followed. */
  navigate: (request: Extract<FrameRequest, { kind: 'navigate' }>) => boolean
  /** The address the page shows for a destination, as its link would, or `undefined` when it cannot be followed. */
  href: (destination: FrameDestination) => string | undefined
  focus: (take: boolean) => void
  /** A ticket from one of its ticket functions with `body`, or the app's socket ticket of one of its sockets sealing `params`. */
  ticket: (fn: string, body: Record<string, unknown> | undefined, params: Record<string, string> | undefined) => Promise<string>
  /** Reads a sibling of the file a viewer's frame opened, by its name; absent where the frame opened no file. */
  file?: (name: string) => Promise<Blob>
}

/**
 * Handles one request of a frame: only what its spec declares, its actions and ticket functions by name, form
 * values only where it edits a field, and files only among the siblings of the file it opened. A refused request gets an error naming why, and an action or ticket its answer.
 */
export const handleFrameRequest = (request: FrameRequest, spec: FrameSpec, handlers: FrameHandlers, send: (message: HostSend) => void) => {
  switch (request.kind) {
    case 'height':
      return handlers.height(request.height)
    case 'form.set':
    case 'form.validity': {
      if (!handlers.form) return send({ kind: 'error', code: 'no-form', about: request.kind })
      return request.kind === 'form.set' ? handlers.form.set(request.value) : handlers.form.validity(request.valid, request.message)
    }
    case 'action.run': {
      if (!(spec.actions ?? []).includes(request.name)) {
        send({ kind: 'error', code: 'undeclared-action', about: request.name })
        return send({ kind: 'action.done', id: request.id, ok: false, problem: `"${request.name}" is not one of the frame's actions` })
      }
      const { id, kind: _kind, ...action } = request
      return void handlers.action(action).then(
        (outcome) => send({ kind: 'action.done', id, ...outcome }),
        // The person was told why, as by the action's button; the frame learns only that it failed
        () => send({ kind: 'action.done', id, ok: false, problem: 'The action failed' }),
      )
    }
    case 'navigate':
      if (!handlers.navigate(request)) send({ kind: 'error', code: 'bad-destination' })
      return
    case 'links':
      return send({ kind: 'links.done', id: request.id, hrefs: request.destinations.map((destination) => (destination && handlers.href(destination)) ?? null) })
    case 'focus':
      return handlers.focus(request.take)
    case 'ticket': {
      // A ticket function of its own, or one of its sockets, which the app's own ticket opens
      if (![...(spec.tickets ?? []), ...(spec.sockets ?? [])].includes(request.function)) {
        send({ kind: 'error', code: 'undeclared-ticket', about: request.function })
        return send({ kind: 'ticket.done', id: request.id, ok: false, problem: `"${request.function}" is none of the frame's ticket functions or sockets` })
      }
      // Params are sealed only into the app's own socket ticket; a ticket function of the frame's takes a body
      if (request.params && (spec.tickets ?? []).includes(request.function)) {
        return send({ kind: 'ticket.done', id: request.id, ok: false, problem: `${request.function} is a ticket function, which takes a body, not params` })
      }
      return void handlers.ticket(request.function, request.body, request.params).then(
        (ticket) => send({ kind: 'ticket.done', id: request.id, ok: true, ticket }),
        // A function that refused says why in its problem; anything else gets only a generic word
        (error: unknown) => send({ kind: 'ticket.done', id: request.id, ok: false, problem: isApiError(error) ? error.message : `${request.function} gave no ticket` }),
      )
    }
    case 'file.read': {
      if (!handlers.file) return send({ kind: 'file.done', id: request.id, ok: false, problem: 'The frame opened no file, so it has no siblings' })
      return void handlers.file(request.name).then(
        (content) => send({ kind: 'file.done', id: request.id, ok: true, content }),
        () => send({ kind: 'file.done', id: request.id, ok: false, problem: `${request.name} could not be read` }),
      )
    }
  }
}
