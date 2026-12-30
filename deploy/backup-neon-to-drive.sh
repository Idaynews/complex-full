#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

: "${NEON_DATABASE_URL:?Missing NEON_DATABASE_URL secret}"
: "${GOOGLE_DRIVE_CLIENT_ID:?Missing GOOGLE_DRIVE_CLIENT_ID secret}"
: "${GOOGLE_DRIVE_CLIENT_SECRET:?Missing GOOGLE_DRIVE_CLIENT_SECRET secret}"
: "${GOOGLE_DRIVE_REFRESH_TOKEN:?Missing GOOGLE_DRIVE_REFRESH_TOKEN secret}"
: "${BACKUP_ENCRYPTION_PASSPHRASE:?Missing BACKUP_ENCRYPTION_PASSPHRASE secret}"

if [[ ! "${NEON_DATABASE_URL}" =~ :5432/ ]]; then
  echo "Refusing backup: NEON_DATABASE_URL must use the direct Neon session endpoint on port 5432 (not the transaction pooler)." >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
STAMP="$(date -u +'%Y%m%dT%H%M%SZ')"
DUMP_FILE="$WORK_DIR/restomax-db-$STAMP.dump"
ENCRYPTED_FILE="$DUMP_FILE.enc"

echo "Creating PostgreSQL custom-format dump..."
pg_dump --dbname="$NEON_DATABASE_URL" --format=custom --no-owner --no-acl --file="$DUMP_FILE"
test -s "$DUMP_FILE"

echo "Encrypting database dump..."
openssl enc -aes-256-cbc -salt -pbkdf2 -iter 600000 -md sha256 \
  -in "$DUMP_FILE" -out "$ENCRYPTED_FILE" \
  -pass env:BACKUP_ENCRYPTION_PASSPHRASE
test -s "$ENCRYPTED_FILE"
DIGEST="$(sha256sum "$ENCRYPTED_FILE" | awk '{print $1}')"
HMAC="$(openssl dgst -sha256 -hmac "$BACKUP_ENCRYPTION_PASSPHRASE" "$ENCRYPTED_FILE" | awk '{print $2}')"
FILE_NAME="$(basename "$ENCRYPTED_FILE")"

echo "Obtaining a short-lived Google Drive access token..."
TOKEN_RESPONSE="$(curl --fail --silent --show-error \
  --request POST 'https://oauth2.googleapis.com/token' \
  --header 'Content-Type: application/x-www-form-urlencoded' \
  --data-urlencode "client_id=$GOOGLE_DRIVE_CLIENT_ID" \
  --data-urlencode "client_secret=$GOOGLE_DRIVE_CLIENT_SECRET" \
  --data-urlencode "refresh_token=$GOOGLE_DRIVE_REFRESH_TOKEN" \
  --data-urlencode 'grant_type=refresh_token')"
ACCESS_TOKEN="$(jq -er '.access_token' <<<"$TOKEN_RESPONSE")"
unset TOKEN_RESPONSE

DRIVE_API='https://www.googleapis.com/drive/v3'
FOLDER_NAME='RestoMAX-Encrypted-Backups'
FOLDER_QUERY="name = '$FOLDER_NAME' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"

FOLDERS="$(curl --fail --silent --show-error --get "$DRIVE_API/files" \
  --header "Authorization: Bearer $ACCESS_TOKEN" \
  --data-urlencode "q=$FOLDER_QUERY" \
  --data-urlencode 'pageSize=10' \
  --data-urlencode 'fields=files(id,name)')"
FOLDER_ID="$(jq -r '.files[0].id // empty' <<<"$FOLDERS")"

if [[ -z "$FOLDER_ID" ]]; then
  FOLDER_BODY="$(jq -n --arg name "$FOLDER_NAME" \
    '{name:$name,mimeType:"application/vnd.google-apps.folder"}')"
  FOLDER_RESPONSE="$(curl --fail --silent --show-error \
    --request POST "$DRIVE_API/files?fields=id" \
    --header "Authorization: Bearer $ACCESS_TOKEN" \
    --header 'Content-Type: application/json' \
    --data "$FOLDER_BODY")"
  FOLDER_ID="$(jq -er '.id' <<<"$FOLDER_RESPONSE")"
  unset FOLDER_BODY FOLDER_RESPONSE
fi
unset FOLDERS

echo "Starting resumable upload to Google Drive..."
FILE_SIZE="$(wc -c < "$ENCRYPTED_FILE" | tr -d ' ')"
METADATA="$(jq -n --arg name "$FILE_NAME" --arg folder "$FOLDER_ID" \
  --arg digest "$DIGEST" --arg hmac "$HMAC" \
  '{name:$name,parents:[$folder],description:("SHA-256: "+$digest+"; HMAC-SHA256: "+$hmac)}')"
HEADERS_FILE="$WORK_DIR/upload-headers.txt"
curl --fail --silent --show-error \
  --request POST 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name' \
  --dump-header "$HEADERS_FILE" --output /dev/null \
  --header "Authorization: Bearer $ACCESS_TOKEN" \
  --header 'Content-Type: application/json; charset=UTF-8' \
  --header 'X-Upload-Content-Type: application/octet-stream' \
  --header "X-Upload-Content-Length: $FILE_SIZE" \
  --data "$METADATA"
UPLOAD_URL="$(awk 'BEGIN{IGNORECASE=1} tolower($1)=="location:" {gsub("\\r","",$2); print $2}' "$HEADERS_FILE" | tail -n 1)"
if [[ -z "$UPLOAD_URL" ]]; then
  echo "Google Drive did not return a resumable upload URL." >&2
  exit 1
fi
UPLOAD_RESPONSE="$(curl --fail --silent --show-error \
  --request PUT "$UPLOAD_URL" \
  --header 'Content-Type: application/octet-stream' \
  --data-binary "@$ENCRYPTED_FILE")"
UPLOADED_ID="$(jq -er '.id' <<<"$UPLOAD_RESPONSE")"
unset UPLOAD_URL UPLOAD_RESPONSE METADATA

echo "Uploaded encrypted backup: $FILE_NAME (Drive file ID: $UPLOADED_ID)"
echo "Encrypted file SHA-256: $DIGEST"
echo "Encrypted file HMAC-SHA256: $HMAC"

# Keep the 11 most recent encrypted dumps in this dedicated folder.
FILES_JSON="$(curl --fail --silent --show-error --get "$DRIVE_API/files" \
  --header "Authorization: Bearer $ACCESS_TOKEN" \
  --data-urlencode "q='$FOLDER_ID' in parents and name contains 'restomax-db-' and trashed = false" \
  --data-urlencode 'pageSize=100' \
  --data-urlencode 'orderBy=createdTime desc' \
  --data-urlencode 'fields=files(id,name,createdTime)')"
while IFS= read -r STALE_ID; do
  [[ -z "$STALE_ID" ]] && continue
  curl --fail --silent --show-error --request DELETE "$DRIVE_API/files/$STALE_ID" \
    --header "Authorization: Bearer $ACCESS_TOKEN" >/dev/null
  echo "Removed expired backup: $STALE_ID"
done < <(jq -r '.files[11:][]?.id' <<<"$FILES_JSON")

unset ACCESS_TOKEN FILES_JSON
echo "Backup completed successfully."
