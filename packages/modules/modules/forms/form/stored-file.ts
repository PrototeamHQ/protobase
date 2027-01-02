/** The name a stored file was uploaded under. */
export const nameOf = (uri: string) => new URLSearchParams(uri.slice(uri.indexOf('?') + 1)).get('name') ?? ''
