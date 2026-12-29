import assert from 'node:assert/strict'

// Run the installed command directly so stderr is exclusively its JSON response.
export const checkModuleErrors = async (cwd, env) => {
  const report = async (...args) => {
    const child = Bun.spawn(['bun', 'node_modules/@protobase/cli/bin/protobase.mjs', 'module', 'add', ...args, '--json'], {
      cwd, env, stderr: 'pipe',
    })
    const text = await new Response(child.stderr).text()
    assert.equal(await child.exited, 1, text)
    const { error, ...details } = JSON.parse(text)
    assert.ok(error.length)
    return details
  }
  const module = '@fixture/modules/extra'
  const requirement = {
    kind: 'module', module, path: '@fixture/modules/entries', dependency: '@fixture/modules/entries', range: '*', needed: '*',
    reason: 'Uses the entries table',
    steps: [
      'Run protobase module add @fixture/modules/entries.',
      'Run protobase module eject @fixture/modules/extra, then edit its requirement and the source that uses it.',
    ],
  }
  const option = { kind: 'option', module, option: 'enabled', message: 'Expected true or false.' }
  const target = { kind: 'target', module: '@fixture/modules/absent', message: 'No module "absent"; choose from @fixture/modules/entries, @fixture/modules/extra' }

  assert.deepEqual(await report('@fixture/modules/entries'), {
    code: 'module_options', issues: [{ module: '@fixture/modules/entries', option: 'table', message: 'Choose "entries".' }],
  })
  assert.deepEqual(await report(module, '--options', '{"enabled":true}'), { code: 'module_requirements', issues: [requirement] })
  assert.deepEqual(await report(module), { code: 'module_addition', issues: [option, requirement] })
  assert.deepEqual(await report(module, target.module), { code: 'module_addition', issues: [target, option, requirement] })
}
