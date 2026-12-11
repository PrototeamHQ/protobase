// Protobase's push provider in its iOS and Android app: Capacitor's push plugin, with FCM on Android and APNs on iOS.
// ProtobasePush runs this file before the page's own scripts, on both platforms, and the shell takes it from
// window.protobasePushProvider (PushProvider in @protobase/ui).
'use strict'
{
  const pushPlugin = 'PushNotifications'
  const tokenMs = 15000

  const capacitor = () => window.Capacitor
  const call = (plugin, method) => capacitor().nativePromise(plugin, method, {})
  const named = (name, message) => Object.assign(new Error(message), { name })

  // The plugins push needs on each platform: on iOS, ProtobasePush names what the token registers with.
  const platformPlugins = { android: [pushPlugin], ios: [pushPlugin, 'ProtobasePush'] }

  // ProtobasePush answers the iOS app's bundle id and APNs environment; the server takes the token as lowercase hex.
  const apnsDevice = async (token) => {
    const { appId, environment } = await call('ProtobasePush', 'apns')
    return { kind: 'apns', token: token.toLowerCase(), appId, environment }
  }

  // What each platform's token registers as.
  const devices = { android: async (token) => ({ kind: 'fcm', token }), ios: apnsDevice }

  // Android's `prompt-with-rationale` is a permission not asked yet as well.
  const permissionOf = ({ receive }) => (receive === 'prompt-with-rationale' ? 'prompt' : receive)

  const detect = async () => {
    const plugins = platformPlugins[capacitor().getPlatform()]
    return plugins !== undefined && plugins.every((plugin) => capacitor().isPluginAvailable(plugin))
  }

  // The token the plugin's `register` answers with its `registration` event; its `registrationError` is the reason the
  // push service refused the app.
  const pushToken = async () => {
    let settle
    const answer = new Promise((resolve, reject) => (settle = { resolve, reject }))
    const listeners = [
      capacitor().addListener(pushPlugin, 'registration', (data) => settle.resolve(data.value)),
      capacitor().addListener(pushPlugin, 'registrationError', (data) => settle.reject(named('PushRegistrationError', data.error))),
    ]
    const timer = setTimeout(() => settle.reject(named('PushTokenTimeout', `The push service gave no token within ${tokenMs} ms`)), tokenMs)
    try {
      const [, token] = await Promise.all([call(pushPlugin, 'register'), answer])
      return token
    } finally {
      clearTimeout(timer)
      await Promise.all(listeners.map((listener) => listener.remove()))
    }
  }

  const register = async () => {
    const token = await pushToken()
    return { token, device: await devices[capacitor().getPlatform()](token) }
  }

  // Deletes the token, so the next registration gets a new one, and clears what the app shows, each whether or not the
  // other works.
  const unregister = async () => {
    await Promise.all([call(pushPlugin, 'removeAllDeliveredNotifications'), call(pushPlugin, 'unregister')])
  }

  // A tap hands the app `{ notification: { data } }`: FCM's data on Android, the whole APNs payload on iOS.
  const taps = (receive) => {
    if (!capacitor().isPluginAvailable(pushPlugin)) return () => {}
    const listener = capacitor().addListener(pushPlugin, 'pushNotificationActionPerformed', (action) => receive(action.notification?.data))
    return () => listener.remove()
  }

  window.protobasePushProvider = {
    detect,
    permission: async () => permissionOf(await call(pushPlugin, 'checkPermissions')),
    requestPermission: async () => permissionOf(await call(pushPlugin, 'requestPermissions')),
    register,
    unregister,
    taps,
  }
}
