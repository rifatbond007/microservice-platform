# syntax=docker/dockerfile:1.7
# One Dockerfile for all backend services. Build from the repo root:
#   docker build -f docker/service.Dockerfile --build-arg SERVICE=auth -t ecommerce/auth .
FROM node:20-alpine AS base
RUN apk add --no-cache openssl
WORKDIR /app

# Manifests only, so dependency layers survive source changes.
FROM base AS manifests
COPY package.json package-lock.json ./
COPY packages/common/package.json packages/common/
COPY packages/inter-service/package.json packages/inter-service/
COPY packages/events/package.json packages/events/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY services/admin/package.json services/admin/
COPY services/auth/package.json services/auth/
COPY services/cart/package.json services/cart/
COPY services/gateway/package.json services/gateway/
COPY services/notification/package.json services/notification/
COPY services/order/package.json services/order/
COPY services/payment/package.json services/payment/
COPY services/product/package.json services/product/
COPY services/search/package.json services/search/
COPY services/user/package.json services/user/

# Shared by every service: identical layers, built and cached once.
FROM manifests AS workspace
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-audit --no-fund
COPY packages packages
RUN npm run build:packages

FROM workspace AS build
ARG SERVICE
COPY services/${SERVICE} services/${SERVICE}
RUN cd services/${SERVICE} && npx prisma generate && npm run build

FROM manifests AS prod-deps
ARG SERVICE
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
      -w services/${SERVICE} -w packages/common -w packages/inter-service -w packages/events \
 && if [ "${SERVICE}" = auth ]; then npm rebuild bcrypt; fi \
 && mkdir -p services/${SERVICE}/node_modules/@prisma

FROM base AS runtime
ARG SERVICE
ENV NODE_ENV=production
COPY --from=prod-deps /app/node_modules node_modules
COPY --from=prod-deps /app/services/${SERVICE}/node_modules services/${SERVICE}/node_modules
COPY --from=build /app/packages/common/package.json packages/common/
COPY --from=build /app/packages/common/dist packages/common/dist
COPY --from=build /app/packages/inter-service/package.json packages/inter-service/
COPY --from=build /app/packages/inter-service/dist packages/inter-service/dist
COPY --from=build /app/packages/events/package.json packages/events/
COPY --from=build /app/packages/events/dist packages/events/dist
COPY --from=build /app/services/${SERVICE}/node_modules/@prisma/${SERVICE} services/${SERVICE}/node_modules/@prisma/${SERVICE}
COPY --from=build /app/services/${SERVICE}/package.json services/${SERVICE}/
COPY --from=build /app/services/${SERVICE}/dist services/${SERVICE}/dist
WORKDIR /app/services/${SERVICE}
USER node
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/index.js"]
