/** What a source says, for a person: on one line, at most this long, and without what neither the database nor a notification takes. */
export const plainWords = (words: string, most = 1000) => words.slice(0, most).replace(/[\s\p{Cc}\p{Cs}]+/gu, ' ').trim()
