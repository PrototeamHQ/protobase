import { expect, it } from 'vitest'
import { withCamera } from './android-camera'
import { templateManifest } from './android-template-fixture'

it('asks for the camera without requiring one, and refuses a manifest that has it or no end', () => {
  const changed = withCamera(templateManifest)
  expect(changed).toContain('    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>')
  expect(() => withCamera(changed)).toThrow('already has the camera permission')
  expect(() => withCamera('<manifest>')).toThrow('does not end with')
})
