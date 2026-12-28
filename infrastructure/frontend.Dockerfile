FROM node:22-slim AS build
WORKDIR /app
COPY package*.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci -w frontend -w shared --include-workspace-root
COPY shared shared
COPY frontend frontend
RUN npm run build -w frontend

FROM nginx:1.29-alpine
COPY infrastructure/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
