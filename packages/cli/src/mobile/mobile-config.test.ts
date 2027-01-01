import { generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { checkMobileConfig } from './mobile-config'

describe('checkMobileConfig', () => {
  it('says what to add without a mobile section', () => {
    expect(() => checkMobileConfig(undefined)).toThrow("This project has no mobile section: add `mobile: { appId: 'com.example.app' }`")
  })

  it('takes an app id iOS and Android both accept, and extra plugins', () => {
    expect(checkMobileConfig({ appId: 'com.example.Shop2' })).toEqual({ appId: 'com.example.Shop2' })
    expect(checkMobileConfig({ appId: 'com.example.shop', plugins: { '@capacitor/camera': '^8.0.0' } })).toEqual({ appId: 'com.example.shop', plugins: { '@capacitor/camera': '^8.0.0' } })
    for (const appId of ['shop', 'com.1shop', 'com.example-shop.app', 'com.example_shop', 'com..shop', 7]) {
      expect(() => checkMobileConfig({ appId }), String(appId)).toThrow('mobile.appId must be a reverse-DNS id')
    }
  })

  it("takes the path of the app's icon, and refuses one that is no path", () => {
    expect(checkMobileConfig({ appId: 'com.example.shop', icon: 'icon.png' })).toEqual({ appId: 'com.example.shop', icon: 'icon.png' })
    for (const icon of ['', 7, { file: 'icon.png' }]) {
      expect(() => checkMobileConfig({ appId: 'com.example.shop', icon }), String(icon)).toThrow("mobile.icon must be the path of the app's icon from the project's folder")
    }
  })

  it('takes what the camera is used for, and refuses an empty one', () => {
    expect(checkMobileConfig({ appId: 'com.example.shop', camera: 'Scans codes' })).toEqual({ appId: 'com.example.shop', camera: 'Scans codes' })
    for (const camera of ['', ' ', true]) expect(() => checkMobileConfig({ appId: 'com.example.shop', camera }), String(camera)).toThrow('mobile.camera must say what the app uses the camera for')
  })

  it('takes the splash section, checked', () => {
    expect(checkMobileConfig({ appId: 'com.example.shop', splash: { image: 'splash.png' } })).toEqual({ appId: 'com.example.shop', splash: { image: 'splash.png' } })
    expect(() => checkMobileConfig({ appId: 'com.example.shop', splash: { background: 7 } })).toThrow('mobile.splash.background must be a colour')
  })

  it('refuses plugins that are not a record of strings', () => {
    for (const plugins of [['@capacitor/camera'], { '@capacitor/camera': 8 }, 'camera']) {
      expect(() => checkMobileConfig({ appId: 'com.example.shop', plugins })).toThrow("mobile.plugins must map each plugin's npm name")
    }
  })

  it('refuses the packages Protobase pins, and the live-update plugin with its own reason', () => {
    for (const name of ['@capacitor/app', '@capacitor/keyboard', '@capacitor/splash-screen', '@capacitor/core', '@capacitor/cli', '@protobase/mobile']) {
      expect(() => checkMobileConfig({ appId: 'com.example.shop', plugins: { [name]: '8.0.0' } })).toThrow(`mobile.plugins lists ${name}, which comes with Protobase at a fixed version`)
    }
    expect(() => checkMobileConfig({ appId: 'com.example.shop', plugins: { '@capawesome/capacitor-live-update': '8.7.1' } })).toThrow("live updates come with Protobase's updater")
    for (const spec of ['file:../x', '../x', '/x', '~/x']) {
      expect(() => checkMobileConfig({ appId: 'com.example.shop', plugins: { '@protobase/mobile': spec } }), spec).toThrow('which comes with Protobase at a fixed version')
    }
  })

  it('refuses a plugin name that is not an npm package name, before anything joins it into a path', () => {
    for (const name of ['../../..', '@s/..', 'a/b']) {
      expect(() => checkMobileConfig({ appId: 'com.example.shop', plugins: { [name]: 'file:../x' } })).toThrow(`mobile.plugins lists ${JSON.stringify(name)}, which is not an npm package name`)
    }
  })

  it('refuses plugins fetched over a connection that is not secure', () => {
    for (const spec of ['http://host/x.tgz', 'git://host/x.git', 'git+http://host/x.git']) {
      expect(() => checkMobileConfig({ appId: 'com.example.shop', plugins: { x: spec } }), spec).toThrow('over a connection that is not secure')
    }
    expect(checkMobileConfig({ appId: 'com.example.shop', plugins: { x: 'git+https://host/x.git' } }).plugins).toEqual({ x: 'git+https://host/x.git' })
  })

  it("takes the live updater's public key, and refuses one that is not an RSA public key", () => {
    const publicKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey.export({ format: 'pem', type: 'spki' })
    expect(checkMobileConfig({ appId: 'com.example.shop', publicKey })).toEqual({ appId: 'com.example.shop', publicKey })
    expect(() => checkMobileConfig({ appId: 'com.example.shop', publicKey: 'abc' })).toThrow('mobile.publicKey must be a PEM public key')
  })
})
