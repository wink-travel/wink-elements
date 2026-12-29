# The image pull request builds run in (see README.md in this folder).
FROM node:24-bookworm@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f
# A new volume mounted on /cache takes over this owner.
RUN mkdir -p /cache /work && chown node:node /cache /work
USER node
ENV npm_config_cache=/cache npm_config_update_notifier=false npm_config_fund=false npm_config_audit=false HUSKY=0
WORKDIR /work
