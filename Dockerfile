# The planner as a static site behind nginx: non-root, works with a read-only root filesystem (tmpfs on /tmp).
# How to run it (compose, sprites, team feed, health, update, rollback): docs/access/DOCKER.md
# Both base images are pinned by digest; change tag and digest together.

# ---- build ----
FROM node:22.23.5-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS build
WORKDIR /app
COPY package.json package-lock.json ./
# No install scripts: the build needs only typescript, vite and the calculator, which work without theirs
# (wrangler's and playwright's would set up a runtime and browsers).
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY src src
COPY public public
# The team feed the Top teams window starts with. A path is on the app's own site (nginx proxies it, deploy/nginx.conf).
# Empty keeps the app's own default: no feed until the user types one.
ARG VITE_TEAM_FEED_URL=
RUN VITE_TEAM_FEED_URL="$VITE_TEAM_FEED_URL" npm run build && rm -f dist/_headers

# ---- runtime ----
FROM nginxinc/nginx-unprivileged:1.30.6-alpine-slim@sha256:5d8bb9437d74a600ec5dbf90c035451c724dc33eac8d3a71078f6f8612c345f6 AS runtime
USER 0
COPY deploy/nginx-main.conf /etc/nginx/nginx.conf
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.inc /etc/nginx/conf.d/security-headers.inc
COPY deploy/healthcheck.sh /usr/local/bin/planner-health
COPY --from=build /app/dist /usr/share/nginx/html
# The sprites are not in the image (Nintendo artwork): they are mounted at html/sprites, read-only.
RUN mkdir -p /usr/share/nginx/html/sprites && chmod 0555 /usr/local/bin/planner-health && chmod -R a+rX /usr/share/nginx/html
USER 101
EXPOSE 8080
# nginx directly: the base image's entrypoint scripts only rewrite config files, which a read-only root refuses.
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
STOPSIGNAL SIGQUIT
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["planner-health"]
ARG GIT_SHA=unknown
LABEL org.opencontainers.image.revision=$GIT_SHA
