import { describe, expect, it } from 'vitest'
import { withCameraUse, withLocalNetworking } from './info-plist'

const plist = '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n\t<key>UIViewControllerBasedStatusBarAppearance</key>\n\t<true/>\n</dict>\n</plist>\n'

describe('withLocalNetworking', () => {
  it('allows local networking, and nothing else, at the end of the dict', () => {
    const changed = withLocalNetworking(plist)
    expect(changed).toContain('<key>NSAppTransportSecurity</key>\n\t<dict>\n\t\t<key>NSAllowsLocalNetworking</key>\n\t\t<true/>\n\t</dict>\n</dict>\n</plist>\n')
    expect(changed).not.toContain('NSAllowsArbitraryLoads')
  })

  it('refuses a plist that has its own transport security, or no end', () => {
    expect(() => withLocalNetworking(withLocalNetworking(plist))).toThrow('already has NSAppTransportSecurity')
    expect(() => withLocalNetworking('<plist>')).toThrow('does not end with')
  })
})

it('says what the app uses the camera for, and refuses a plist that already does', () => {
  const changed = withCameraUse(plist, 'Scans codes & labels')
  expect(changed).toContain('\t<key>NSCameraUsageDescription</key>\n\t<string>Scans codes &amp; labels</string>\n</dict>\n</plist>\n')
  expect(() => withCameraUse(changed, 'again')).toThrow('already has NSCameraUsageDescription')
})
