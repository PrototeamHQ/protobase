import type { SyncSource, SyncSourceOptions } from './sync-types'

/**
 * Declares an outside system, once for every resource kept in step with it (`.sync()`): where it is, how the app signs
 * in to it and how often it is asked what changed.
 *
 * @example
 * ```ts
 * export const crm = syncSource({
 *   name: 'crm', label: 'CRM', url: 'https://crm.example.com/api', every: '1 minute',
 *   headers: () => ({ authorization: `Bearer ${process.env.CRM_TOKEN}` }),
 * })
 * ```
 */
export const syncSource = (options: SyncSourceOptions): SyncSource => {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(options.name)) throw new Error(`Sync source "${options.name}": its name may only hold letters, digits and "_"`)
  return { kind: 'sync-source', ...options, label: options.label ?? options.name }
}
