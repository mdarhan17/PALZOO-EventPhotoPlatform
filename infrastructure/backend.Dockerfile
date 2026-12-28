FROM node:22-slim AS build
WORKDIR /app
COPY package*.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci -w backend -w shared --include-workspace-root
COPY shared shared
COPY backend backend
RUN npm run build -w backend && npm prune --omit=dev -w backend -w shared

FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/* && mkdir /data && chown node /data
WORKDIR /app/backend
COPY --from=build /app/node_modules /app/node_modules
COPY --from=build /app/backend/dist dist
COPY --from=build /app/backend/package.json .
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
