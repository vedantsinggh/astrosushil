FROM node:22-alpine AS dependencies

WORKDIR /app

COPY package*.json ./

RUN npm ci

FROM node:22-alpine AS builder

WORKDIR /app

COPY --from=dependencies /app/node_modules ./node_modules
COPY . .

# Browser requests use this URL. Use /api/v1 when the reverse proxy serves the API
# and website on the same origin.
ARG NEXT_PUBLIC_API_URL=/api/v1
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL

# Server Components use this URL for public API reads. Supply an isolated API URL
# for testing and the private/internal API URL for production runtime deployment.
ARG ASTRO_API_BASE_URL=
ENV ASTRO_API_BASE_URL=$ASTRO_API_BASE_URL

ARG NEXT_PUBLIC_APP_ENV=production
ENV NEXT_PUBLIC_APP_ENV=$NEXT_PUBLIC_APP_ENV
ARG NEXT_PUBLIC_ENABLE_TRACKING=false
ENV NEXT_PUBLIC_ENABLE_TRACKING=$NEXT_PUBLIC_ENABLE_TRACKING
ARG NEXT_PUBLIC_META_PIXEL_ID_PRIMARY=
ENV NEXT_PUBLIC_META_PIXEL_ID_PRIMARY=$NEXT_PUBLIC_META_PIXEL_ID_PRIMARY
ARG NEXT_PUBLIC_META_PIXEL_ID_SECONDARY=
ENV NEXT_PUBLIC_META_PIXEL_ID_SECONDARY=$NEXT_PUBLIC_META_PIXEL_ID_SECONDARY

RUN npm run build

FROM node:22-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

EXPOSE 3000

CMD ["node", "server.js"]
