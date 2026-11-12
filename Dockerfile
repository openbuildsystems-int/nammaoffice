FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM dependencies AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_GA_ID=
ARG NEXT_PUBLIC_GTM_ID=
ARG NEXT_PUBLIC_META_PIXEL_ID=
ENV NEXT_PUBLIC_GA_ID=$NEXT_PUBLIC_GA_ID NEXT_PUBLIC_GTM_ID=$NEXT_PUBLIC_GTM_ID NEXT_PUBLIC_META_PIXEL_ID=$NEXT_PUBLIC_META_PIXEL_ID
# These are public iframe URLs, also present in rendered page markup.
# Secret submission URLs and admin credentials are runtime configuration only.
ARG FORMS_MODE=embed
ARG ZOHO_EMBED_URL_BOOKINGS=
ARG ZOHO_EMBED_URL_COMPANY=
ARG ZOHO_EMBED_URL_SERVICE_REQUEST=
ARG ZOHO_EMBED_URL_USER=
ARG ZOHO_EMBED_URL_VENDOR=
ENV FORMS_MODE=$FORMS_MODE ZOHO_EMBED_URL_BOOKINGS=$ZOHO_EMBED_URL_BOOKINGS ZOHO_EMBED_URL_COMPANY=$ZOHO_EMBED_URL_COMPANY ZOHO_EMBED_URL_SERVICE_REQUEST=$ZOHO_EMBED_URL_SERVICE_REQUEST ZOHO_EMBED_URL_USER=$ZOHO_EMBED_URL_USER ZOHO_EMBED_URL_VENDOR=$ZOHO_EMBED_URL_VENDOR
RUN npm run build

FROM node:24-bookworm-slim AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 CLIENT_DATA_DIR=/data/clients
RUN groupadd --system --gid 1001 website && useradd --system --uid 1001 --gid website website && mkdir -p /data/clients && chown -R website:website /data
COPY --from=build --chown=website:website /app/.next/standalone ./
COPY --from=build --chown=website:website /app/.next/static ./.next/static
COPY --from=build --chown=website:website /app/public ./public
USER website
EXPOSE 3000
CMD ["node", "server.js"]
