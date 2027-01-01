// Three large libraries among the host modules (see ../host-modules.ts), each loaded when something first asks for it.
// They load at once rather than with import(), as a script or a CommonJS package in a bundle may `require()` them, and
// Bun refuses that for a module that loads asynchronously. This file is CommonJS, since only there a `require` stays
// one that the bundler of the runtime's single file follows. Each library is required through an ES module that imports
// it, as a `require` of the library itself loads its CommonJS build, a second copy beside the one the server imports.
// This folder is JavaScript, as the build copies it to dist as it is.
module.exports = {
  '@modelcontextprotocol/server': () => require('./mcp-sdk.js').library,
  '@react-email/render': () => require('./react-email-render.js').library,
  'react-email': () => require('./react-email.js').library,
}
