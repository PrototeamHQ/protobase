import type { MetaFrame } from '@protobase/client'
import { frameCsp, withCsp } from './frame-csp'

/** A frame's page whose content is not the one its build named by hash, so it is not drawn. */
export class FramePageMismatch extends Error {
  constructor(src: string) {
    super(`The frame page ${src} is not the one the app was built with`)
  }
}

const bytesOf = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

/** The SHA-256 of each inline script of the page, in base64, as a Content-Security-Policy names a script it runs. */
export const inlineScriptHashes = async (html: string) => {
  const scripts = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('script:not([src])')]
  return Promise.all(scripts.map(async (script) => base64(await bytesOf(script.textContent ?? ''))))
}

/**
 * The document a frame draws: its page, read from the app's origin under `basePath` and checked against the SHA-256
 * its build named, with a Content-Security-Policy that runs only the page's own scripts and connects only to `sockets`.
 */
export const framePageDocument = async (frame: MetaFrame, { basePath, sockets }: { basePath: string; sockets: readonly string[] }) => {
  const response = await fetch(`${basePath}${frame.src}`, { credentials: 'omit' })
  if (!response.ok) throw new Error(`The frame page ${frame.src} answered ${response.status}`)
  const html = await response.text()
  if (frame.sha256 !== undefined && hex(await bytesOf(html)) !== frame.sha256) throw new FramePageMismatch(frame.src)
  return withCsp(html, frameCsp({ scripts: await inlineScriptHashes(html), sockets }))
}
