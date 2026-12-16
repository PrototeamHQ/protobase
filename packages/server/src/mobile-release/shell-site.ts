import type { KeyObject } from 'node:crypto'
import { releaseStatementFile } from '@protobase/schema/internal'
import { composeRelease, type ReleaseFile } from './release'

/** The shell release a static site serves: the shell's files, the key that signs them and their order. */
export type ShellSiteInput = { files: ReleaseFile[]; key: KeyObject; order: number[] }

// Every file's URL names its content, by its hashed name or the `?h=` the updater asks with, so it is kept for good;
// the statement, which names the current release, only briefly, and the updater asks for it with `?t=` besides.
const headers = `/*
  Cache-Control: public, max-age=31536000, immutable
/${releaseStatementFile}
  ! Cache-Control
  Cache-Control: public, max-age=60
`

// The host's own files beside the release's: its headers, and a 404 page, without which it answers a missing path
// with the shell's index.html.
const hostFiles = ['_headers', '404.html']

/**
 * Every file of the static site that serves the shell release of `files` to host apps, by its path on the site: one
 * release for every app, its statement bound to `order` alone (`composeRelease`), at `release.json`, each file at its
 * own path, as an app's own origin serves the release.json its build wrote beside its files, and the host's
 * `_headers` and an empty `404.html`.
 */
export const shellReleaseSite = ({ files, key, order }: ShellSiteInput) => {
  const clash = files.find((file) => hostFiles.includes(file.href))
  if (clash) throw new Error(`The shell has a ${clash.href}, a file the site's host reads`)
  const release = composeRelease(files, { key, binding: { order } })
  const encode = (text: string) => new TextEncoder().encode(text)
  return new Map<string, Uint8Array>([...release.files, [releaseStatementFile, release.statement], ['_headers', encode(headers)], ['404.html', new Uint8Array()]])
}
