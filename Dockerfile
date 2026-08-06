FROM node:22-alpine

WORKDIR /app

RUN corepack enable

COPY . .

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @scalyns/api-contracts build \
  && pnpm --filter @scalyns/design-tokens build \
  && pnpm --filter @scalyns/ui build \
  && pnpm --filter @scalyns/sdk build \
  && pnpm --filter @scalyns/email build \
  && pnpm --filter @scalyns/db build

EXPOSE 3000 3001 3002 4000
