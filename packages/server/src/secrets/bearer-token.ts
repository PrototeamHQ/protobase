/** The token of an `Authorization: Bearer <token>` header, its scheme in any case (RFC 9110); any other header, or one with a space in the token, carries none. */
export const bearerToken = (header: string | null | undefined) => header?.match(/^Bearer +(\S+)$/i)?.[1]
