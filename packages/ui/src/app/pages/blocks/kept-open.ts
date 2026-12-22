/** Whether a named `Details` is open as the address keeps it: its `true` or `false`, or undefined when it says nothing. */
export const keptOpen = (value: string | undefined) => (value === 'true' ? true : value === 'false' ? false : undefined)
