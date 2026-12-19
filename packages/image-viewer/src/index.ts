import { definePlugin } from '@protobase/ui'

/**
 * The image viewer plugin an app attaches with `defineUi({ extends: [imageViewer] })`. The admin app opens stored
 * images itself, so it registers no viewer: attaching it changes nothing, until the client plugin system goes.
 */
export default definePlugin({ name: 'image-viewer' })
