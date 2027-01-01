import type { HeldFile } from '@protobase/schema'
import { filePath } from '@protobase/schema/internal'
import { signedDownloadUrl } from './download-url'
import type { FilesRuntime } from './runtime'
import { parseUri } from './uri'

/** Links the paths of a file: at a public provider's permanent address, or signed for the field of the record that holds it. */
export const fileLinker = (files: FilesRuntime, provider: string, { resource, key, field, expires }: Omit<HeldFile, 'uri'> & { expires: number }) => {
  const { public: isPublic, publicUrl } = files.providers[provider]!
  if (isPublic) return async (path: string) => (publicUrl ? `${publicUrl}/${path}` : filePath(files.path, provider, path))
  return (path: string) => signedDownloadUrl(files.signer, files.path, { provider, path, resource, key, field, expires })
}

/** A link to the file a record holds, for whoever is given it; `undefined` for one of a provider the app does not have. */
export const heldFileUrl = async (files: FilesRuntime | undefined, { uri, ...held }: HeldFile, expires: number) => {
  const ref = parseUri(uri)
  if (!files || !ref || !files.providers[ref.provider]) return
  return fileLinker(files, ref.provider, { ...held, expires })(ref.path)
}
