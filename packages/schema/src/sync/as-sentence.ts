/** Another system's words as a sentence of their own, which end as it ended them, else with a full stop. */
export const asSentence = (words: string) => (/[.!?…]$/.test(words.trim()) ? words.trim() : `${words.trim()}.`)
