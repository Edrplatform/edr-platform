#!/bin/sh
# Connection Manager entrypoint script
# Ensures JWT keys exist before starting the server

set -e

CERTS_DIR="${CERTS_DIR:-/app/certs}"

echo "[entrypoint] Checking certificates in $CERTS_DIR..."

# Generate JWT keys if missing or if jwt_public.pem is a directory (broken state)
if [ -d "$CERTS_DIR/jwt_public.pem" ]; then
    echo "[entrypoint] jwt_public.pem is a directory (broken state) — removing and regenerating..."
    rm -rf "$CERTS_DIR/jwt_public.pem"
fi

if [ ! -f "$CERTS_DIR/jwt_private.pem" ] || [ ! -f "$CERTS_DIR/jwt_public.pem" ]; then
    echo "[entrypoint] Generating JWT RSA key pair..."
    openssl genrsa -out "$CERTS_DIR/jwt_private.pem" 2048
    openssl rsa -in "$CERTS_DIR/jwt_private.pem" -pubout -out "$CERTS_DIR/jwt_public.pem"
    chmod 600 "$CERTS_DIR/jwt_private.pem"
    chmod 644 "$CERTS_DIR/jwt_public.pem"
    echo "[entrypoint] JWT keys generated successfully."
else
    echo "[entrypoint] JWT keys already exist."
fi

echo "[entrypoint] Starting connection-manager..."
exec /app/connection-manager "$@"
