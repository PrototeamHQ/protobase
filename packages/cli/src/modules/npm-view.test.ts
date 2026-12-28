import { expect, it } from 'vitest'
import { npmShellEnv } from './npm-view'

it('keeps installed npm launchers on Windows PATH and excludes app and relative directories', () => {
  const app = 'C:\\work\\app'
  const env = npmShellEnv(app, {
    Path: ['.', 'scripts', '\\tools', app, `${app}\\node_modules\\.bin`, '"C:\\Program Files\\nodejs"', 'D:\\tools'].join(';'),
    NPM_CONFIG_REGISTRY: 'https://registry.example.test',
  })
  expect(env).toEqual({
    Path: 'C:\\Program Files\\nodejs;D:\\tools',
    NPM_CONFIG_REGISTRY: 'https://registry.example.test',
    NoDefaultCurrentDirectoryInExePath: 'true',
  })
})
