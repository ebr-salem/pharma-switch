FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/shared-domain/package.json packages/shared-domain/tsconfig.json ./packages/shared-domain/
COPY apps/api/package.json apps/api/tsconfig.json ./apps/api/

RUN npm install --workspaces --include-workspace-root

COPY packages/shared-domain/src ./packages/shared-domain/src
RUN npm --workspace=@pharma/shared-domain run build

COPY apps/api/src ./apps/api/src
RUN npm --workspace=@pharma/api run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/shared-domain/package.json ./packages/shared-domain/package.json
COPY --from=builder --chown=node:node /app/packages/shared-domain/dist ./packages/shared-domain/dist
COPY --from=builder --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --chown=node:node apps/api/data ./apps/api/data

USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]
