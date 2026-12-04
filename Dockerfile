# Runtime-only image. The Next build happens in CI on the runner (which has the
# seeded Postgres on localhost); this just packages the standalone output.
FROM node:22-slim
# Patch OS packages, and drop npm/npx/corepack (not used at runtime: CMD and the
# healthcheck only call `node`) so npm's bundled deps don't ship in the image.
RUN apt-get update && apt-get -y upgrade && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY .next/standalone ./
COPY .next/static ./.next/static
EXPOSE 3000
CMD ["node","server.js"]
