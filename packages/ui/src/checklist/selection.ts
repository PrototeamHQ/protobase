import type { FormChoice } from '@protobase/layout'

/** Only the explicit choice covers the rest. Ticking each other box separately never selects it. */
export const checklistSelection = (choices: FormChoice[], selected: string[]) => {
  const covering = choices.find((choice) => choice.coversAll)
  const ordered = covering ? [covering, ...choices.filter((choice) => choice !== covering)] : choices
  const covered = covering !== undefined && selected.includes(String(covering.id))
  const checked = new Set(covered ? ordered.map(({ id }) => String(id)) : selected)
  const toggle = (choice: FormChoice, previous: string[]) => {
    if (choice === covering) return covered ? previous : ordered.map(({ id }) => String(id))
    if (covered) return [...checked]
    const id = String(choice.id)
    return checked.has(id) ? selected.filter((item) => item !== id) : [...selected, id]
  }
  return { covering, ordered, covered, checked, toggle }
}
