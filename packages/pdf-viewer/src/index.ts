import { definePlugin } from '@protobase/ui'

/**
 * The PDF viewer plugin an app attaches with `defineUi({ extends: [pdfViewer] })`. The admin app opens stored PDF files
 * itself, so it registers no viewer: attaching it changes nothing, until the client plugin system goes.
 */
export default definePlugin({ name: 'pdf-viewer' })
