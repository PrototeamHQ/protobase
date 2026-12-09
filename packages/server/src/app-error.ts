/**
 * A failure the app must fix itself, which Protobase's own code throws: the app's config, its environment or its
 * migrations are not what this version takes. It counts as the app's wherever it is thrown (`errorOrigin`), so the
 * serve runtime exits with 78 for it and it is reported to the app's DSN (see
 * https://docs.protobase.net/reference/cli/#exit-codes).
 */
export class AppError extends Error {
  override name = 'AppError'
}
