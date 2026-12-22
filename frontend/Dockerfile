FROM node:22.22.0-bookworm-slim AS build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
ARG BUILD_COMMIT=unknown
ENV BUILD_COMMIT=$BUILD_COMMIT VITE_ANALYSIS_API_URL=/api
RUN npm run build
FROM nginx:1.28.2-alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
