/** The longest title, body and url, as a push message takes them, and the most bytes of `data` as JSON. */
export const historyLimits = { title: 256, body: 2048, url: 2048, dataBytes: 4096 } as const
