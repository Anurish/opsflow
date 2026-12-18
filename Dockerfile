FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json prisma.config.ts ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY apps/api/prisma/schema.prisma apps/api/prisma/schema.prisma
RUN npm run generate

FROM dependencies AS api
ENV NODE_ENV=production
COPY apps/api apps/api
RUN npm run build -w @opsflow/api
USER node
EXPOSE 4000
CMD ["sh","-c","npm run migrate && exec node apps/api/dist/main.js"]

FROM dependencies AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 API_INTERNAL_URL=http://api:4000
COPY apps/web apps/web
RUN npm run build -w @opsflow/web
USER node
EXPOSE 3000
CMD ["npm","run","start","-w","@opsflow/web"]
