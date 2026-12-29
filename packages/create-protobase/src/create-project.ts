import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { databaseUrl, envFile, withDatabasePort, withDatabaseUrl, withoutDatabaseUrl, withoutPassword } from './env-file'
import { generateApp } from './generate'
import { composeFile, databaseScripts } from './local-database'

/**
 * A new project's database: a PostgreSQL of its own in .protobase/postgres, which protobase dev and the db:* scripts
 * run; a Postgres in Docker on `port`; or the existing one at `url`.
 */
export type ProjectDatabase = { own: true } | { port: number } | { url: string }

/** What a new project gets beyond its preset's files: the secret its .env signs cookies with, and its database. */
export type ProjectSettings = { secret: string; database: ProjectDatabase }

/** `.gitignore` with .protobase/ in it, where the CLI keeps the project's types and its own PostgreSQL. */
export const withProtobaseIgnored = (gitignore: string) => {
  const lines = gitignore.split('\n').map((line) => line.trim())
  if (lines.includes('.protobase') || lines.includes('.protobase/')) return gitignore
  return `${gitignore}${gitignore === '' || gitignore.endsWith('\n') ? '' : '\n'}.protobase/\n`
}

const writeEnv = (targetDir: string, presetExample: string, secret: string, database: ProjectDatabase) => {
  if ('url' in database) {
    writeFileSync(path.join(targetDir, '.env.example'), withDatabaseUrl(presetExample, withoutPassword(database.url)))
    writeFileSync(path.join(targetDir, '.env'), envFile(withDatabaseUrl(presetExample, database.url), secret))
    return
  }
  if ('port' in database) {
    const example = withDatabasePort(presetExample, database.port)
    writeFileSync(path.join(targetDir, '.env.example'), example)
    writeFileSync(path.join(targetDir, '.env'), envFile(example, secret))
    writeFileSync(path.join(targetDir, 'docker-compose.yml'), composeFile(databaseUrl(example)))
    return
  }
  const example = withoutDatabaseUrl(presetExample)
  writeFileSync(path.join(targetDir, '.env.example'), example)
  writeFileSync(path.join(targetDir, '.env'), envFile(example, secret))
  // The folder says the project runs its own PostgreSQL, so the commands before the first `protobase dev`, such as
  // `protobase migrate`, start it too.
  mkdirSync(path.join(targetDir, '.protobase', 'postgres'), { recursive: true })
}

/**
 * Writes a new project to `targetDir` from `templateDir`, which the build writes from a preset, and returns its
 * package.json, named after the folder. Its .gitignore leaves out .protobase/. On a PostgreSQL of its own its .env and
 * .env.example set no DATABASE_URL, and .protobase/postgres is made for the CLI to keep it in; on a Postgres in Docker
 * it gets db:up and db:down for the docker-compose.yml it adds, whose Postgres takes `port` in .env.example and in a
 * .env with `secret`; on an existing database its .env has that database's URL and `secret`, and .env.example the URL
 * without its password. The folder may exist only when it is empty.
 */
export const createProject = (templateDir: string, targetDir: string, { secret, database }: ProjectSettings) => {
  if (existsSync(targetDir) && readdirSync(targetDir).length > 0) throw new Error(`${targetDir} is not empty`)
  cpSync(templateDir, targetDir, { recursive: true })
  // The template carries the files packing would leave out, such as .gitignore, with a leading _.
  for (const file of readdirSync(targetDir).filter((file) => file.startsWith('_'))) {
    renameSync(path.join(targetDir, file), path.join(targetDir, file.slice(1)))
  }
  const gitignore = path.join(targetDir, '.gitignore')
  if (existsSync(gitignore)) writeFileSync(gitignore, withProtobaseIgnored(readFileSync(gitignore, 'utf8')))

  return configureProject(targetDir, readFileSync(path.join(targetDir, '.env.example'), 'utf8'), { secret, database })
}

const configureProject = (targetDir: string, example: string, { secret, database }: ProjectSettings) => {
  const packageFile = path.join(targetDir, 'package.json')
  const source = JSON.parse(readFileSync(packageFile, 'utf8'))
  const scripts = 'port' in database ? { ...databaseScripts, ...source.scripts } : source.scripts
  const manifest = { ...source, name: path.basename(targetDir), scripts }
  writeFileSync(packageFile, `${JSON.stringify(manifest, null, 2)}\n`)

  writeEnv(targetDir, example, secret, database)
  return manifest
}

/** The interactive command adds local development settings to the generated files. */
export const createScratch = async (targetDir: string, settings: ProjectSettings, packagesDir?: string) => {
  await generateApp({ name: path.basename(targetDir), modules: [], targetDir, packagesDir })
  const example = 'DATABASE_URL=postgres://protobase:protobase@localhost:55432/scratch\nPROTOBASE_SECRET=change-me-generate-with-openssl-rand-base64-32\n'
  return configureProject(targetDir, example, settings)
}
