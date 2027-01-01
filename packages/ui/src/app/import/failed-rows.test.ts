import { describe, expect, it } from 'vitest'
import { setFallbackLocale } from '../../locale/active-locale'
import { createCsvParser } from './csv-chunks'
import { failedRowsCsv } from './failed-rows'
import { sheetRows } from './sheet-file'

const read = async (text: string) => {
  const rows = []
  for await (const row of sheetRows(new File([text], 'rows.csv'))) rows.push(row.cells)
  return rows
}

describe('failedRowsCsv', () => {
  it('writes the file\'s columns, the line and the problems of each row, in line order, as CSV that reads back the same', () => {
    const text = failedRowsCsv(['Name', 'Amount'], [
      { line: 9, cells: ['Globex', null], problems: ['Amount: is empty, and it is required'] },
      { line: 3, cells: ['Acme, "the" first', 12.5], problems: ['Name: taken', 'Amount: too high'] },
    ])
    expect(text.startsWith('﻿')).toBe(true)
    const parser = createCsvParser()
    expect([...parser.push(text), ...parser.end()]).toEqual([
      ['Name', 'Amount', 'Line', 'Problems'],
      ['Acme, "the" first', '12.5', '3', 'Name: taken; Amount: too high'],
      ['Globex', '', '9', 'Amount: is empty, and it is required'],
    ])
  })

  it('keeps a text a spreadsheet would run as a formula text, a number a number, and reads back both as they were', async () => {
    const cells = ['=HYPERLINK("https://example.com")', '@SUM(A1)', '-5', "'=1"]
    const text = failedRowsCsv(['=A', 'B', 'C', 'D'], [{ line: 2, cells, problems: ['=B: taken'] }])
    expect(text).toContain(`"'=HYPERLINK(""https://example.com"")",'@SUM(A1),-5,''=1,2,'=B: taken\r\n`)
    setFallbackLocale('nl')
    const dutch = failedRowsCsv(['A'], [{ line: 2, cells: ['=1'], problems: [] }])
    setFallbackLocale('en')
    expect(await read(dutch)).toEqual([['A', 'Regel (protobase apostrophes)', 'Problemen (apostrofs toegevoegd) (protobase apostrophes)'], ['=1', '2', '']])
    expect(await read(text)).toEqual([['=A', 'B', 'C', 'D', 'Line (protobase apostrophes)', 'Problems (apostrophes added) (protobase apostrophes)'], [...cells, '2', '=B: taken']])
  })

  it('reads back a text that looks like a number as it was, its plus and leading zeros too', async () => {
    const cells = ['+31612345678', '+31 6 1234 5678', '0031612345678', '007', '-0612', '1e5']
    const text = failedRowsCsv(['A', 'B', 'C', 'D', 'E', 'F'], [{ line: 2, cells, problems: ['B: taken'] }])
    expect(text).toContain("'+31612345678,'+31 6 1234 5678,0031612345678,007,'-0612,1e5,")
    expect((await read(text))[1]).toEqual([...cells, '2', 'B: taken'])
  })

  it('leaves the apostrophes of any other file, even one whose last header ends the same way', async () => {
    for (const headers of [['Code', "Angle [']"], ['Code', 'Notes (protobase apostrophes)'], ['Row (protobase apostrophes)', 'Notes (protobase apostrophes)']]) {
      expect(await read(`${headers.join(',')}\r\n'=1,'-x\r\n`)).toEqual([headers, ["'=1", "'-x"]])
    }
  })
})
