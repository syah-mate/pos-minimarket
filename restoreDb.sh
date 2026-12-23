#!/bin/bash
# Restore database dari file .zst di folder script ini ke MONGODB_URI di .env.
# PERINGATAN: memakai --drop, koleksi yang sama di database target akan ditimpa.
set -o pipefail

BACKUP_PATH="$(dirname "$(realpath "$0")")"

if [ ! -f "$BACKUP_PATH/.env" ]; then
    echo "Error: .env tidak ditemukan di $BACKUP_PATH"
    exit 1
fi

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

DATABASE_NAME="${DATABASE_NAME:-$(echo "${MONGODB_URI%%\?*}" | sed 's#.*/##')}"
if [ -z "$DATABASE_NAME" ]; then
    echo "Error: nama database tidak ada di MONGODB_URI. Isi DATABASE_NAME di .env."
    exit 1
fi

if ! ls "$BACKUP_PATH"/*.zst > /dev/null 2>&1; then
    echo "Tidak ada file backup .zst di $BACKUP_PATH"
    exit 1
fi

TARGET_HOST=$(echo "$MONGODB_URI" | sed -E 's#.*@##; s#mongodb(\+srv)?://##; s#[/?].*##')
echo "Target restore: database '$DATABASE_NAME' di $TARGET_HOST"
echo "Pilih file backup:"

select FILE in "$BACKUP_PATH"/*.zst; do
    if [ -n "$FILE" ]; then
        break
    fi
    echo "Pilihan tidak valid."
done

read -r -p "Database '$DATABASE_NAME' di $TARGET_HOST akan ditimpa. Ketik 'ya' untuk lanjut: " CONFIRM
if [ "$CONFIRM" != "ya" ]; then
    echo "Dibatalkan."
    exit 1
fi

TEMP_DIR="${FILE%.zst}-uncompressed"
mkdir -p "$TEMP_DIR"
if ! zstd -d "$FILE" -c | tar -xf - -C "$TEMP_DIR"; then
    echo "Error: gagal dekompres '$FILE'."
    rm -rf "$TEMP_DIR"
    exit 1
fi

BSON_DIR=$(find "$TEMP_DIR" -type d -name "$DATABASE_NAME" -print -quit)
if [ -z "$BSON_DIR" ]; then
    echo "Error: folder database '$DATABASE_NAME' tidak ada di dalam backup."
    rm -rf "$TEMP_DIR"
    exit 1
fi

if mongorestore --uri="$MONGODB_URI" --db "$DATABASE_NAME" --drop "$BSON_DIR"; then
    echo "Restore selesai dari $FILE"
    restore_status=0
else
    echo "Error saat restore"
    restore_status=1
fi

rm -rf "$TEMP_DIR"
exit "$restore_status"
