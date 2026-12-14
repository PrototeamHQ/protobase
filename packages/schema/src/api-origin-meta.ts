/**
 * The `<meta name>` whose `content` names the origin of the API the shell calls, such as `https://shop.example.com`, for
 * a page served from elsewhere: `protobase ios` and `protobase android` write it into the app's `index.html`. Without it, the shell calls
 * the API on its own origin.
 */
export const apiOriginMeta = 'protobase-api-origin'

/**
 * The `<meta name>` whose `content` names the origin the shell's sockets connect to, such as `https://shop.example.com`,
 * for a page whose API requests a view forwards, as the official app's workspace view does, which it cannot do for
 * sockets. Without it, sockets go to the API's origin.
 */
export const socketOriginMeta = 'protobase-socket-origin'
