FROM node:22-bookworm-slim AS ui
WORKDIR /web
COPY frontend/package*.json frontend/.npmrc ./
COPY frontend/patches ./patches
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN VITE_IS_LANDING_DEFAULT=false VITE_APP_OPENREPLAY_PROJECT_KEY="" VITE_APP_REDIRECT_URL="" npm run build -- --mode selfhosted

FROM golang:1.24-alpine AS core
WORKDIR /src
COPY backend/go.mod backend/go.sum ./
RUN go mod download && go mod verify
COPY backend/ ./
# Include local attachments in the self-hosted config generated on first run.
RUN printf '\nstorage:\n  storage_type: local\n  base_path: ./uploads\n  max_user_storage: 10737418240\n' >> config/selfhosted.yaml.example
COPY --from=ui /web/dist ./frontend/dist
RUN CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags="-s -w -X donetick.com/core/config.Commit=887454e" -o /donetick .

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata && adduser -D -u 10001 donetick
WORKDIR /app
RUN mkdir config uploads data && chown donetick:donetick config uploads data
COPY --from=core /donetick /usr/local/bin/donetick
USER donetick
ENV DT_ENV=selfhosted DT_SQLITE_PATH=/app/data/donetick.db
EXPOSE 2021
HEALTHCHECK --interval=10s --timeout=4s --start-period=15s --retries=4 CMD wget -q -O /dev/null http://127.0.0.1:2021/api/v1/health || exit 1
CMD ["donetick"]
