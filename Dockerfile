FROM node:22.23.4-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund && mkdir .mailroom && chown node:node .mailroom /app
COPY --chown=node:node apps ./apps
COPY --chown=node:node packages ./packages
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node migrations ./migrations
ENV MAILROOM_CONTAINER=1
USER node
EXPOSE 8797
CMD ["node","scripts/start.mjs","--demo"]
