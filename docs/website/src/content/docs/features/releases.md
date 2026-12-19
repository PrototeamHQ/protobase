---
title: Releases
description: How Protobase is released and versioned, and what a release keeps working.
---

- [Releases](/reference/versioning/#releases): Every fix and feature is released when it lands, as npm packages, published with provenance, and images of one version.
- [Version rules](/reference/versioning/#versions-below-10): Semantic versioning. Below 1.0 a minor version may break.
- [Bundled and locked projects](/reference/versioning/#bundled-and-locked-projects): A project that lists the `@protobase` packages as dev dependencies, or not at all, runs on the CLI's own and updates with a newer CLI, with nothing of Protobase installed. Listed as dependencies, they lock it to one version.
- [Bundles and runtimes](/reference/versioning/#bundles-and-runtimes): The CLI runs every project whose version specifier holds its own version, and a bundle names the version it was built with, for the host to serve it on.
- [One shell for every app](/reference/versioning/#the-shell): The admin app is prebuilt once per release with no project code, so a host can serve a newer release's fixes to an app without a rebuild.
- [Runtime updates](/reference/versioning/#runtime-updates): Admins see whether the runtime has an update and start it from the app, when the host offers one.
- [New version notice](/reference/versioning/#a-new-version-under-an-open-page): An open page keeps working when the server moves to a new Protobase version, and offers a reload.
