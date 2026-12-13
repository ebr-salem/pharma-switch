FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/shared-domain/package.json packages/shared-domain/tsconfig.json ./packages/shared-domain/
COPY apps/web/package.json apps/web/tsconfig.json apps/web/vite.config.ts apps/web/tailwind.config.js apps/web/postcss.config.js apps/web/index.html ./apps/web/

RUN npm install --workspaces --include-workspace-root

COPY packages/shared-domain/src ./packages/shared-domain/src
RUN npm --workspace=@pharma/shared-domain run build

COPY apps/web/public ./apps/web/public
COPY apps/web/src ./apps/web/src
RUN npm --workspace=@pharma/web run build

FROM nginx:1.27-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
