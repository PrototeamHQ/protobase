import en from './en.json' with { type: 'json' }
import { addCatalogue } from './messages'
import nl from './nl.json' with { type: 'json' }
import partsEn from './parts.en.json' with { type: 'json' }
import partsNl from './parts.nl.json' with { type: 'json' }

/** Puts every language's texts in place at once, for what has no screen to wait on a load: workers, tests and stories. */
export const addAllCatalogues = () => {
  addCatalogue('en', { ...en, ...partsEn })
  addCatalogue('nl', { ...nl, ...partsNl })
}
