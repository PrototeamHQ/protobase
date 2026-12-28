import type { DialogModel, ReaderTexts } from '@protobase/layout'
import type { ResourceModel, ViewModel } from '@protobase/schema'
import type { RecordKeyInput, ToolRecord } from '../records'

/** What the caller may do on a resource, as `/api/meta` says it: the buttons of its actions follow it. */
export type ActionPermissions = { update: boolean; delete: boolean }

/**
 * The actions a caller may see, as `/api/meta` serves them to them in their language: the resources they may read with
 * their views, whose `actions` leave out the flows they cannot run, what they may do on each, the dialogs their flows
 * open and the app's texts those dialogs name.
 */
export type ActionCatalog = { models: ResourceModel[]; views: ViewModel[]; permissions: Record<string, ActionPermissions>; dialogs: DialogModel[]; texts?: ReaderTexts }

/** One error of a function's problem, as a dialog shows it: under the input `field` names, worded by `code` or `message`. */
export type FunctionError = { field?: string; code?: string; params?: Record<string, unknown>; message: string }

/** What an API function answered: its JSON, or the problem it refused with, a status below 500. */
export type FunctionAnswer = { ok: true; value: unknown } | { ok: false; slug: string; message: string; errors: FunctionError[] }

/** A function read (`GET` with `query`) or call (`POST` with `body`), as a flow makes them. */
export type FunctionRequest = { method: 'GET'; query: Record<string, string> } | { method: 'POST'; body: Record<string, unknown> }

/** The caller's named actions and what runs them on the server, as the MCP endpoint gives its tools. */
export type ToolActions = {
  catalog: () => Promise<ActionCatalog>
  /** Calls an API function as the caller, through its gate, as its route does. */
  call: (name: string, request: FunctionRequest) => Promise<FunctionAnswer>
  /** The resource whose record an API function acts on, for a function with a `target`. */
  targetOf: (name: string) => string | undefined
  /**
   * Runs the AI action `action` on a record as the caller, as `POST /{resource}/{key}:generate` does, refusing with 412
   * a record that changed since `etag`.
   */
  generate: (resource: string, key: RecordKeyInput, action: string, etag: string) => Promise<ToolRecord>
  /**
   * Runs the create action `action` on a record as the caller with the answers to its inputs, as
   * `POST /{resource}/{key}:create` does: the resource it created in and the record it wrote.
   */
  create: (resource: string, key: RecordKeyInput, action: string, inputs: Record<string, unknown>) => Promise<ToolRecord & { resource: string }>
}
