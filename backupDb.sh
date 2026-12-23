#!/bin/bash
# Backup database dari MONGODB_URI di .env menjadi file .zst di folder script ini.
set -o pipefail

BACKUP_PATH="$(dirname "$(realpath "$0")")"
DATE=$(date +%Y-%m-%d_%H-%M)

if [ ! -f "$BACKUP_PATH/.env" ]; then
    echo "Error: .env tidak ditemukan di $BACKUP_PATH"
    exit 1
fi

# Load .env (strip tanda kutip)
while IFS='=' read -r key val; do
    case "$key" in ''|\#*) continue ;; esac
    val="${val%\"}"; val="${val#\"}"
    val="${val%\'}"; val="${val#\'}"
    export "$key=$val"
done < <(grep -v '^[[:space:]]*#' "$BACKUP_PATH/.env")

if [ -z "$MONGODB_URI" ]; then
    echo "Error: MONGODB_URI belum diisi."
    exit 1
fi

# Nama database = path terakhir di URI, tanpa query string.
DATABASE_NAME="${DATABASE_NAME:-$(echo "${MONGODB_URI%%\?*}" | sed 's#.*/##')}"
if [ -z "$DATABASE_NAME" ]; then
    echo "Error: nama database tidak ada di MONGODB_URI. Isi DATABASE_NAME di .env."
    exit 1
fi

# Tampilkan host saja, jangan tampilkan kredensial.
echo "Backup database '$DATABASE_NAME' dari $(echo "$MONGODB_URI" | sed -E 's#.*@##; s#mongodb(\+srv)?://##; s#[/?].*##')"

BACKUP_DIR="$BACKUP_PATH/$DATABASE_NAME-$DATE"
COMPRESSED_FILE="$BACKUP_DIR.zst"

if ! mongodump --uri="$MONGODB_URI" --db="$DATABASE_NAME" --out "$BACKUP_DIR"; then
    echo "Error saat mongodump"
    rm -rf "$BACKUP_DIR"
    exit 1
fi

if ! tar -cf - -C "$BACKUP_PATH" "$DATABASE_NAME-$DATE" | zstd -f -o "$COMPRESSED_FILE"; then
    echo "Error saat kompres backup"
    rm -rf "$BACKUP_DIR"
    exit 1
fi

rm -rf "$BACKUP_DIR"
echo "Backup selesai: $COMPRESSED_FILE"
