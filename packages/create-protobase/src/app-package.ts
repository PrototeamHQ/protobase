/** A bundled project gets the framework and its types from its CLI. */
export const appPackage = (version: string) => ({
  name: 'app',
  private: true,
  type: 'module',
  scripts: {
    'db:migrate': 'protobase migrate',
    doctor: 'protobase doctor',
    typecheck: 'protobase types && tsc --noEmit',
    protobase: 'protobase',
    build: 'protobase build',
    serve: 'protobase serve dist',
    dev: 'protobase dev',
  },
  devDependencies: {
    '@protobase/cli': `^${version}`,
    '@protobase/config': `^${version}`,
    '@protobase/layout': `^${version}`,
    '@protobase/schema': `^${version}`,
    '@protobase/server': `^${version}`,
    '@protobase/ui': `^${version}`,
    '@types/node': '^22.20.5',
    '@types/react': '^19.3.0',
    typescript: '^7.0.2',
  },
})

export const tsconfig = {
  extends: './.protobase/tsconfig.json',
  compilerOptions: {
    target: 'ES2023', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx',
    strict: true, noUncheckedIndexedAccess: true, verbatimModuleSyntax: true,
    isolatedModules: true, skipLibCheck: true, noEmit: true, types: ['node'],
  },
  exclude: ['node_modules', 'dist'],
}
