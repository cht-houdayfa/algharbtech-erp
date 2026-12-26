# Production image of the Algharb interface (Next.js).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
# "school" builds the schools-only edition (menu and home page), "grocery" the grocery one; empty = the full ERP.
# APP_BRAND: the name of the shop on the sign-in page (empty = the software's own name).
ARG APP_EDITION=""
ARG APP_BRAND=""
ENV NEXT_TELEMETRY_DISABLED=1 APP_EDITION=$APP_EDITION APP_BRAND=$APP_BRAND
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ARG APP_EDITION=""
ARG APP_BRAND=""
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 APP_EDITION=$APP_EDITION APP_BRAND=$APP_BRAND
COPY --from=build --chown=node:node /app/package.json /app/next.config.ts ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next ./.next
USER node
EXPOSE 3000
CMD ["node_modules/.bin/next", "start", "-p", "3000"]
