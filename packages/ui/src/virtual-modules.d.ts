// The module the shell's build resolves to the client code the hosting platform bundles, or to an empty one.
declare module 'virtual:protobase-internal-client' {
  const client: import('./internal/internal-client').InternalClient
  export default client
}
