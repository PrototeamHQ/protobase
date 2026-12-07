import { describe, expect, it } from 'vitest'
import { transactionControl } from './transaction-control'

describe('transactionControl', () => {
  it.each([
    ['begin;\ncreate table a (id int);\ncommit;\n', 'BEGIN'],
    ['create table a (id int); commit;', 'COMMIT'],
    ['-- the rest\nrollback;', 'ROLLBACK'],
    ['/* a note */ savepoint s;\ncreate table a (id int);\nrelease savepoint s;', 'SAVEPOINT'],
    ['START TRANSACTION;', 'START'],
    ['create table a (id int);\nend;', 'END'],
  ])('refuses a file that begins, ends or splits its transaction: %s', (text, word) => {
    expect(transactionControl('002_a.sql', text)).toBe(
      `002_a.sql has ${word}, but \`migrate\` runs every file inside its own transaction, which a file cannot begin, end or split: remove it, and put what must run outside a transaction, such as \`create index concurrently\`, in 002_a.after.sql, which runs once the transaction commits`,
    )
  })

  it('takes the words inside strings, quoted names, comments and function bodies for what they are', () => {
    const text = [
      "insert into notes (body) values ('done; commit; begin');",
      'create table "begin; end" (id int);',
      '-- commit; once reviewed',
      '/* rollback; */',
      'create function f() returns void language plpgsql as $body$ begin perform 1; end $body$;',
      'do $$ begin raise notice $n$;commit$n$; end $$;',
      'create table ends (id int);',
    ].join('\n')
    expect(transactionControl('002_a.sql', text)).toBeUndefined()
  })
})
