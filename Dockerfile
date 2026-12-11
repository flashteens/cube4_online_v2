FROM node:22-slim AS build
WORKDIR /app

# Copy workspace manifests first for optimal Docker layer caching
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY play/package.json ./play/
COPY website/package.json ./website/
RUN npm ci

# Copy repository sources and build (synthesizes SFX, syncs assets, builds all workspaces)
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080

COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY play/package.json ./play/
COPY website/package.json ./website/
RUN npm ci --omit=dev

COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/play/dist ./play/dist
COPY --from=build /app/website/dist ./website/dist

EXPOSE 8080
CMD ["node", "server/dist/index.js", "--unified"]
