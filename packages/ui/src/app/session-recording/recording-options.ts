import type { PostHogConfig } from 'posthog-js'

/**
 * The attribute that keeps an element out of session recordings, its children included: the shell puts it on the
 * values of `.sensitive()` fields (`sensitiveMark`). A recording shows a placeholder of the element's size in its place.
 */
const sensitiveAttribute = 'data-sensitive'

/** Spread on an element to keep it out of session recordings. */
export const sensitiveMark = { [sensitiveAttribute]: '' }

/**
 * How the shell records: capturing nothing until a start opts in, so a choice not stored never means capturing, with
 * the library's settings pinned to one date's defaults, loading no script at run time
 * (the bundled replay records), password inputs and sensitive values never in a recording, cookies on the app's own
 * host, a person profile only for someone identified, which the shell never does, and no exceptions or surveys, which
 * error reporting and the app's own pages cover.
 */
export const recordingOptions = (host: string): Partial<PostHogConfig> => ({
  api_host: host,
  defaults: '2026-08-30',
  opt_out_capturing_by_default: true,
  disable_external_dependency_loading: true,
  person_profiles: 'identified_only',
  cross_subdomain_cookie: false,
  capture_exceptions: false,
  disable_surveys: true,
  session_recording: {
    maskInputOptions: { password: true },
    blockSelector: `[${sensitiveAttribute}]`,
  },
})
