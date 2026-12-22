// @protobase/ui/internal/sheets: the import's own file reader, for the hosting platform's server, which reads the same
// workbooks and CSVs. It loads in a process with no DOM and pulls in no React; `loadTexts('en')` first, as the reader
// words what it refuses. No app imports it, and nothing here is a stable or documented API.
export { sheetNames, sheetRows } from '../app/import/sheet-file'
export { cellText, isSheetDate, isSheetJson, type SheetCell, type SheetRow } from '../app/import/sheet-cell'
export { loadTexts } from '../locale/texts'
