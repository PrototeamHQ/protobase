import type { KeyObject } from 'node:crypto'
import { shellReleaseFile, shellReleasePointer, type MobileReleaseAnswer } from '@protobase/schema/internal'
import { composeRelease, type ReleaseFile } from './release'

/** The shell release a static site serves: the shell's files, the key that signs them, their order and the host apps. */
export type ShellSiteInput = { files: ReleaseFile[]; key: KeyObject; order: number[]; appIds: string[] }

// A bundle id of iOS or an application id of Android: letters, digits, dots, - and _, as a pointer's path takes it.
const appIdShape = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/

// Hashed names and release folders never change, so they are cached for good; only the pointers change in place.
const headers = `/assets/*
  Cache-Control: public, max-age=31536000, immutable
/releases/*
  Cache-Control: public, max-age=31536000, immutable
/apps/*
  Cache-Control: public, max-age=60
`

const encode = (text: string) => new TextEncoder().encode(text)
const same = (a: Uint8Array, b: Uint8Array) => a.byteLength === b.byteLength && a.every((byte, i) => byte === b[i])

/**
 * Every file of a static site that serves the shell release of `files` to the host apps `appIds`, by its path on the
 * site: for each app a release signed for it alone (`composeRelease`, bound to the app and `order`, not to a binary),
 * its files where `shellReleaseFile` puts them, so the apps share the hashed assets, and its pointer
 * (`shellReleasePointer`); and the host's `_headers`, which caches all but the pointers for good, and an empty
 * `404.html`, so a missing file is a 404 rather than another file's bytes.
 */
export const shellReleaseSite = ({ files, key, order, appIds }: ShellSiteInput) => {
  if (appIds.length === 0) throw new Error('A shell release needs at least one app id to sign for')
  const site = new Map<string, Uint8Array>()
  const put = (path: string, content: Uint8Array) => {
    const held = site.get(path)
    if (held && !same(held, content)) throw new Error(`Two files of the shell release would be served at ${path}`)
    site.set(path, content)
  }
  for (const appId of appIds) {
    if (!appIdShape.test(appId)) throw new Error(`${appId} is no app id: letters, digits, - and _, in parts joined by dots`)
    const release = composeRelease(files, { key, binding: { order, appId } })
    for (const [href, file] of release.files) put(shellReleaseFile(release.bundleId, href), file.content)
    const pointer: Pick<MobileReleaseAnswer, 'bundleId' | 'required'> = { bundleId: release.bundleId, required: false }
    put(shellReleasePointer(appId), encode(JSON.stringify(pointer)))
  }
  put('_headers', encode(headers))
  put('404.html', new Uint8Array())
  return site
}
