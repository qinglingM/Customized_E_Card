FROM node:24-bookworm-slim
WORKDIR /srv/calendar
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-fund --no-audit && mkdir /data && chown node:node /data
COPY index.html server.mjs ./
COPY apps ./apps
COPY assets ./assets
COPY packages ./packages
COPY scripts/*.mjs ./scripts/
ENV PORT=8001 BIND_HOST=0.0.0.0 CALENDAR_DATA_DIR=/data PAYMENT_MODE=off
USER node
VOLUME /data
EXPOSE 8001
CMD ["node","server.mjs"]
