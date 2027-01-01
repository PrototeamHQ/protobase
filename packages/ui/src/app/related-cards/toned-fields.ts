/** The fields a card shows: `fields`, after its `tone` when they leave it out, so its colour is never all that says it. */
export const tonedFields = (fields: string[], tone: string | undefined) => (tone === undefined || fields.includes(tone) ? fields : [tone, ...fields])
