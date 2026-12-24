# Build from the repository's root:
#   docker build -f apps/server/Dockerfile -t quell-feed-server .

# Both build stages make files that are the same on every processor, so they run on the
# builder's own.
FROM --platform=$BUILDPLATFORM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/mobile/package.json apps/mobile/
COPY apps/extension/package.json apps/extension/
COPY packages/core/package.json packages/core/
RUN npm ci --ignore-scripts
COPY apps/mobile apps/mobile
COPY packages/core packages/core
RUN npm run build:web

FROM --platform=$BUILDPLATFORM rust:1.98 AS guest
RUN rustup target add wasm32-wasip2
WORKDIR /src
COPY apps/server/guest .
RUN cargo build --release --locked --target wasm32-wasip2

# The version has to match the tag in guest/Cargo.toml.
FROM trailbase/trailbase:0.38.0
USER root
RUN mkdir -p /app/wasm /data && mv /app/traildepot/wasm/*.wasm /app/wasm/ && chown trailbase /data
COPY --from=guest /src/target/wasm32-wasip2/release/quell_server.wasm /app/wasm/
COPY --from=web /src/apps/mobile/dist-web /app/web
COPY apps/server/migrations /app/migrations
COPY apps/server/entrypoint.sh /app/entrypoint.sh
RUN chmod -R a+rX /app
USER trailbase
VOLUME /data
ENTRYPOINT ["tini", "--", "/app/entrypoint.sh"]
CMD []
