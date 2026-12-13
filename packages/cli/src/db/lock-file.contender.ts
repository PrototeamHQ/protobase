// Run by lock-file.test.ts as a process of its own: once the start file exists, so that every contender starts at
// once, takes the lock as many times as asked, writing to the log as it enters and as it leaves, with a pause between.
import { appendFileSync, existsSync } from 'node:fs'
import { lockFile } from './lock-file'

const [file, log, rounds, start] = process.argv.slice(2) as [string, string, string, string]
appendFileSync(log, `ready ${process.pid}\n`)
while (!existsSync(start)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1)
for (let round = 0; round < Number(rounds); round++) {
  const unlock = lockFile(file, 60_000, `${file} stayed taken`)
  appendFileSync(log, `in ${process.pid}\n`)
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5)
  appendFileSync(log, `out ${process.pid}\n`)
  unlock()
}
