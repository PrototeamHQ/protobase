import type { AppIcons, MetaFrame } from '@protobase/server'
import type { BundleLayout } from '../bundle/manifest'

/**
 * What the API serves of a bundle's UI: which of its icons are the project's own, the pages of its frame elements by name; and `access`, the SHA-256 of its config module (`''` for a bundle built without
 * one), which the live tokens' access id must have been recorded for, unless for none (`readLiveAccess`); undefined in
 * development.
 */
export type BundleUi = { icons?: AppIcons; access?: string; frames?: Record<string, MetaFrame> }

export const bundleUi = (manifest: BundleLayout): BundleUi => ({
  ...(manifest.icons && { icons: manifest.icons }),
  access: manifest.access ?? '',
  frames: Object.fromEntries(Object.entries(manifest.frames ?? {}).map(([name, { file, sha256 }]) => [name, { src: `/${file}`, sha256 }])),
})
