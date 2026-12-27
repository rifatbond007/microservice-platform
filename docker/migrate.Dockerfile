# syntax=docker/dockerfile:1.7
FROM node:20-alpine
RUN apk add --no-cache openssl
WORKDIR /app
RUN npm init -y >/dev/null && npm install --no-audit --no-fund prisma@5.22.0
COPY services/admin/prisma schemas/admin/prisma
COPY services/auth/prisma schemas/auth/prisma
COPY services/cart/prisma schemas/cart/prisma
COPY services/gateway/prisma schemas/gateway/prisma
COPY services/notification/prisma schemas/notification/prisma
COPY services/order/prisma schemas/order/prisma
COPY services/payment/prisma schemas/payment/prisma
COPY services/product/prisma schemas/product/prisma
COPY services/search/prisma schemas/search/prisma
COPY services/user/prisma schemas/user/prisma
COPY docker/migrate.sh ./
RUN chown -R node:node /app
USER node
ENTRYPOINT ["sh", "migrate.sh"]
