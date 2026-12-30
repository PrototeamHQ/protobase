# protobase: the serve runtime, compiled with its bytecode into one executable, which serves the API of the
# bundle mounted at /app (`protobase build`'s dist/), or given the folder `/app` its app too, and also runs
# `migrate /app` and `create-admin /app <email>`; the shell of the same release at /opt/protobase/shell, the admin
# app a host serves for the bundle's shell paths instead of its copy; sharp in /node_modules, where a bundle's lookup of
# it ends, as one executable cannot hold it; Bun itself for the healthcheck; and the C++ runtime that sharp and the native
# add-ons in a bundle's node_modules link (libstdc++, libgcc_s). Context: dist/images/protobase (bun run
# images:context), from the release's @protobase packages on npm.
ARG BUN_VERSION=1.4.4

# Built by the Bun the image runs, so its bytecode always matches. It never reads .env or bunfig.toml from its working
# directory, /app. It does read package.json files: without them a compiled Bun resolves a package in the bundle's
# node_modules only through an index.js, never through its "main" or "exports".
FROM oven/bun:${BUN_VERSION} AS build
COPY protobase-serve.js /build/protobase-serve.js
RUN bun build --compile --bytecode --format=esm --target=bun \
  --no-compile-autoload-dotenv --no-compile-autoload-bunfig --compile-autoload-package-json \
  --outfile /build/protobase-serve /build/protobase-serve.js

# Bun installs the add-on for musl beside the one for glibc, which the image has.
COPY sharp/package.json /sharp/package.json
RUN bun install --cwd /sharp --ignore-scripts --silent && rm -rf /sharp/node_modules/@img/*musl*

# Debian 13, as the distroless image: the libraries `protobase build` allows add-ons to link.
FROM debian:trixie-slim AS libs
RUN d=/usr/lib/$(uname -m)-linux-gnu && mkdir -p /out$d && cp -a $d/libstdc++.so.6* $d/libgcc_s.so.1 /out$d/

FROM oven/bun:${BUN_VERSION}-distroless
LABEL org.opencontainers.image.source=https://github.com/PrototeamHQ/protobase
LABEL org.opencontainers.image.description="Protobase's serve runtime: serves, migrates and creates admins for the bundle at /app"
LABEL org.opencontainers.image.licenses=Apache-2.0
# What the runtime does with PROTOBASE_REALTIME_RELAY_ENABLED=true, for a host to read from the image without running
# it: `tolerant` uses the relay for an app it can serve and starts one it cannot without it (reference/realtime-relay).
LABEL net.protobase.serve.relay-switch=tolerant
COPY --from=libs /out/ /
COPY --from=build --chmod=0755 /build/protobase-serve /opt/protobase/protobase-serve
COPY --from=build /sharp/node_modules /node_modules
COPY shell /opt/protobase/shell
ENV NODE_ENV=production PORT=8787
WORKDIR /app
USER nonroot
EXPOSE 8787
HEALTHCHECK --start-period=60s --start-interval=1s CMD ["/usr/local/bin/bun", "--no-install", "-e", "const r = await fetch(`http://127.0.0.1:${process.env.PORT}/health`); process.exit(r.ok ? 0 : 1)"]
ENTRYPOINT ["/opt/protobase/protobase-serve"]
CMD ["/app/protobase.config.js"]
