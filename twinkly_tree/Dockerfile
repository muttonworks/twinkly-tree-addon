# ABOUTME: Minimal Alpine Node 22 container image for the Twinkly 700 3D Tree HA OS Add-on.
# ABOUTME: Zero external npm dependencies; runs the pre-bundled pure TypeScript shader engine directly.
FROM node:22-alpine

WORKDIR /app
COPY app/ /app/

CMD ["node", "/app/daemon.mjs"]
