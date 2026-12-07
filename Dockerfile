FROM node:22-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN apt-get update \
    && apt-get install -y --no-install-recommends procps xauth xvfb \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --include=dev \
    && npx playwright install --with-deps chromium

COPY . .
RUN npm run build \
    && mkdir -p /app/.cache \
    && chown -R node:node /app /ms-playwright

ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npm", "start"]
