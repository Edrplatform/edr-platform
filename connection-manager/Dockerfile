# Build stage
FROM golang:1.24-alpine AS builder

# Install dependencies (protoc + protobuf runtime for code generation)
RUN apk add --no-cache git ca-certificates tzdata protobuf protobuf-dev

# Set working directory
WORKDIR /app

# Copy go mod files
COPY go.mod go.sum ./

# 🚀 السطر السحري لتسريع التحميل وتجاوز اختناق الشبكة
ENV GOPROXY="https://goproxy.io,direct"

# Download dependencies
RUN go mod download

# Install protoc Go plugins
RUN go install google.golang.org/protobuf/cmd/protoc-gen-go@latest && \
    go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@latest

# Copy source code
COPY . .

# Generate protobuf Go files from proto/v1/edr.proto
RUN protoc --go_out=. --go_opt=paths=source_relative \
           --go-grpc_out=. --go-grpc_opt=paths=source_relative \
           proto/v1/edr.proto

# Build the application
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build \
    -ldflags="-w -s -X main.version=${VERSION:-dev}" \
    -o /app/bin/connection-manager \
    ./cmd/server

# Final stage
FROM alpine:3.19

# Install CA certificates, timezone data, and openssl (for JWT key generation at startup)
RUN apk add --no-cache ca-certificates tzdata openssl

# Create non-root user (created but not switched — entrypoint needs root to write certs)
RUN adduser -D -u 1000 edr

# Set working directory
WORKDIR /app

# Copy binary from builder
COPY --from=builder /app/bin/connection-manager /app/connection-manager

# Copy config template
COPY --from=builder /app/config/config.example.yaml /app/config/config.yaml

# Copy entrypoint script
COPY scripts/entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh

# Expose ports
# gRPC port
EXPOSE 50051
# HTTP API/health port (override with HTTP_PORT in compose)
EXPOSE 8082

# Health check (uses HTTP_PORT at runtime; default 8082 for root docker-compose)
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:8082/healthz || exit 1

# Set environment variables
ENV LOG_LEVEL=info
ENV GRPC_PORT=50051
ENV HTTP_PORT=8082

# Run via entrypoint script (generates JWT keys if missing/broken, then starts server)
ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["-config", "/app/config/config.yaml"]
