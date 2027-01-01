const end = '</dict>\n</plist>'

const added = (plist: string, entry: string) => {
  const at = plist.lastIndexOf(end)
  if (at < 0) throw new Error('Info.plist does not end with </dict></plist>')
  return `${plist.slice(0, at)}${entry}${plist.slice(at)}`
}

/** The app's Info.plist allowing plain http to local addresses only (`NSAllowsLocalNetworking`), never to the internet. */
export const withLocalNetworking = (plist: string) => {
  if (plist.includes('<key>NSAppTransportSecurity</key>')) throw new Error('Info.plist already has NSAppTransportSecurity')
  return added(plist, '\t<key>NSAppTransportSecurity</key>\n\t<dict>\n\t\t<key>NSAllowsLocalNetworking</key>\n\t\t<true/>\n\t</dict>\n')
}

const escaped = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** The app's Info.plist with what iOS says as the app first asks for the camera, without which its pages get none. */
export const withCameraUse = (plist: string, use: string) => {
  if (plist.includes('<key>NSCameraUsageDescription</key>')) throw new Error('Info.plist already has NSCameraUsageDescription')
  return added(plist, `\t<key>NSCameraUsageDescription</key>\n\t<string>${escaped(use)}</string>\n`)
}
