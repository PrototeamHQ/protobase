/** Data a template's schema refuses, naming each path; a workflow's step fails with `Mail.InvalidData` on it. */
export class TemplateDataError extends Error {
  constructor(
    readonly template: string,
    readonly issues: { path: string; message: string }[],
  ) {
    super(`Email "${template}" cannot be sent with this data: ${issues.map((issue) => `${issue.path || '(data)'}: ${issue.message}`).join('; ')}`)
    this.name = 'TemplateDataError'
  }
}
