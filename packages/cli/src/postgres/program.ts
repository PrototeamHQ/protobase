import path from 'node:path'

/** The path of PostgreSQL's `name` program, such as pg_ctl, in `bin`: pg_ctl.exe on Windows. */
export const programPath = (bin: string, name: string, platform: string = process.platform) => path.join(bin, platform === 'win32' ? `${name}.exe` : name)
