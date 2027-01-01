import type { Locale } from '@protobase/schema/internal'
import en from '../../locale/en.json' with { type: 'json' }
import nl from '../../locale/nl.json' with { type: 'json' }
import { guardedHeaders, takesApostrophe } from './failed-rows'

// In every language, as a file may come from someone who reads another. Only what reads files imports this, a worker and
// a server process: the page loads the texts of its own language alone.
const catalogues: Record<Locale, typeof en> = { en, nl }
const written = Object.values(catalogues).map((catalogue) => guardedHeaders(catalogue['app/import']))

/** Reads the cells of a CSV file with these headers: without the apostrophes `failedRowsCsv` added when it wrote the file, else as they are. */
export const withoutApostrophes = (headers: string[]) => {
  const guarded = written.some((pair) => pair.every((header, index) => headers.at(index - pair.length) === header))
  return (cells: string[]) => (guarded ? cells.map((cell) => (cell.startsWith("'") && takesApostrophe(cell) ? cell.slice(1) : cell)) : cells)
}
