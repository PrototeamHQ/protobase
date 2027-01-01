const end = '</manifest>'

/** The app's AndroidManifest.xml letting its pages ask for the camera, and a phone or tablet without one still install it. */
export const withCamera = (manifest: string) => {
  if (manifest.includes('android.permission.CAMERA')) throw new Error('AndroidManifest.xml already has the camera permission')
  const at = manifest.lastIndexOf(end)
  if (at < 0) throw new Error('AndroidManifest.xml does not end with </manifest>')
  return `${manifest.slice(0, at)}    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n${manifest.slice(at)}`
}
