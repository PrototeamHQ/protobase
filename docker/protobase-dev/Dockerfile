# protobase-dev: Bun, the `protobase` command of the release installed globally, and the presets at
# /opt/protobase/presets/<name>, with one node_modules that fits every preset installed in /workspace. Copy a preset
# there and `bun install --frozen-lockfile` has nothing to do; installed anywhere else, a preset comes from Bun's cache in
# /opt/bun-cache, without the network. The global CLI builds a bundled project with nothing installed and hands a
# locked one over to its own. @protobase/modules is installed in /workspace beside the framework, so an app in or below
# it uses the release's modules without listing the package. @protobase/types is there and in the cache too, so an app that
# lists only it installs without the network. sharp is in /node_modules, where the lookup of an app in any folder and of the
# global CLI ends, so neither installs it. There is no Node: the presets' scripts and the protobase CLI run on Bun.
# Context: dist/images/protobase-dev (bun run images:context); PROTOBASE_VERSION is the release's version.
ARG BUN_VERSION=1.4.4
FROM oven/bun:${BUN_VERSION}
ARG PROTOBASE_VERSION
LABEL org.opencontainers.image.source=https://github.com/PrototeamHQ/protobase
LABEL org.opencontainers.image.description="Bun and the Protobase presets, with their dependencies installed"
LABEL org.opencontainers.image.licenses=Apache-2.0
COPY presets /opt/protobase/presets
COPY sharp/package.json /tmp/sharp/package.json
RUN chmod -R a+rX /opt/protobase

# Every preset declares the same dependencies, so one install fits them all, and the global CLI is the same packages
# again. It runs at build time, so the cache and both installs land in one layer, hardlinked: installed in a container,
# overlayfs would first copy the whole cache up into that container's layer.
ENV BUN_INSTALL_CACHE_DIR=/opt/bun-cache BUN_INSTALL_GLOBAL_DIR=/opt/protobase/cli
WORKDIR /workspace
RUN test -n "$PROTOBASE_VERSION" \
  && cp /opt/protobase/presets/erp/package.json /opt/protobase/presets/erp/bun.lock . \
  && bun install --frozen-lockfile --ignore-scripts --silent \
  && bun add --no-save --ignore-scripts --silent "@protobase/modules@$PROTOBASE_VERSION" "@protobase/types@$PROTOBASE_VERSION" \
  && bun add --global --silent "@protobase/cli@$PROTOBASE_VERSION" \
  && bun install --cwd /tmp/sharp --ignore-scripts --silent \
  && rm -rf /tmp/sharp/node_modules/@img/*musl* \
  && mv /tmp/sharp/node_modules /node_modules \
  && rm -rf /tmp/sharp \
  && rm -rf /opt/bun-cache/.tmp \
  && chown -R bun:bun /opt/bun-cache /workspace
# In a container `bun install` copies from the cache: a hardlink costs milliseconds a file, as overlayfs first writes the
# file to the container's layer and syncs it to disk. Bun has no config key for this, only the flag, which BUN_OPTIONS adds
# to every bun command. It is set after the install above, whose hardlinks keep the image small.
ENV BUN_OPTIONS=--backend=copyfile
USER bun
