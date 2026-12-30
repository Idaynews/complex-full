#!/usr/bin/env bash
# ==============================================================================
# Resto'MAX — Sauvegarde quotidienne chiffrée PostgreSQL 16 -> Cloudflare R2 Free
# ==============================================================================
# Pré-requis : Docker + openssl + fichier `.env.production` à la racine du dépôt.
# Aucun paquet AWS CLI local requis : l'upload utilise `amazon/aws-cli` en conteneur
# (ou la commande `aws` si déjà installée sur la VM).
#
# Planification quotidienne à 03h00 (crontab -e) :
#   0 3 * * * /opt/restomax/deploy/oracle-cloudflare/backup-postgres-r2.sh >> /var/log/restomax-backup.log 2>&1
#
# Procédure de restauration d'urgence :
#   1. Déchiffrer :
#      openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
#        -in restomax-YYYYMMDD-HHMMSS.dump.enc \
#        -out restomax.dump \
#        -pass env:BACKUP_ENCRYPTION_KEY
#   2. Restaurer dans PostgreSQL :
#      docker compose -f deploy/oracle-cloudflare/docker-compose.yml --env-file .env.production \
#        exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists < restomax.dump
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
ENV_FILE="${ENV_FILE:-${REPO_ROOT}/.env.production}"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"
BACKUP_DIR="${BACKUP_DIR:-${REPO_ROOT}/backups/postgres}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[BACKUP][ERREUR] Fichier d'environnement introuvable : ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

: "${POSTGRES_USER:=restomax}"
: "${POSTGRES_DB:=restomax}"
: "${R2_BUCKET:?R2_BUCKET manquant dans .env.production}"
: "${R2_ACCOUNT_ID:?R2_ACCOUNT_ID manquant dans .env.production}"
: "${R2_ACCESS_KEY_ID:?R2_ACCESS_KEY_ID manquant dans .env.production}"
: "${R2_SECRET_ACCESS_KEY:?R2_SECRET_ACCESS_KEY manquant dans .env.production}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY manquant dans .env.production}"
: "${R2_PREFIX:=prod}"
: "${BACKUP_LOCAL_RETENTION_DAYS:=7}"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
RAW_DUMP="${BACKUP_DIR}/restomax-${TIMESTAMP}.dump"
ENC_DUMP="${RAW_DUMP}.enc"
R2_ENDPOINT="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
R2_URI="s3://${R2_BUCKET}/${R2_PREFIX}/$(basename "${ENC_DUMP}")"

cleanup() {
  rm -f "${RAW_DUMP}"
}
trap cleanup EXIT

echo "[BACKUP] $(date -u +%FT%TZ) — Export PostgreSQL (${POSTGRES_DB})..."
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" \
  exec -T postgres pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" -Fc --no-owner --no-acl > "${RAW_DUMP}"

if [[ ! -s "${RAW_DUMP}" ]]; then
  echo "[BACKUP][ERREUR] Le dump PostgreSQL généré est vide." >&2
  exit 1
fi

echo "[BACKUP] Chiffrement AES-256-CBC (PBKDF2)..."
export BACKUP_ENCRYPTION_KEY
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt \
  -in "${RAW_DUMP}" \
  -out "${ENC_DUMP}" \
  -pass env:BACKUP_ENCRYPTION_KEY
rm -f "${RAW_DUMP}"

echo "[BACKUP] Envoi vers Cloudflare R2 (${R2_URI})..."
if command -v aws >/dev/null 2>&1; then
  AWS_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID}" \
  AWS_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY}" \
  AWS_DEFAULT_REGION="auto" \
  aws s3 cp "${ENC_DUMP}" "${R2_URI}" --endpoint-url "${R2_ENDPOINT}" --only-show-errors
else
  docker run --rm \
    -e AWS_ACCESS_KEY_ID="${R2_ACCESS_KEY_ID}" \
    -e AWS_SECRET_ACCESS_KEY="${R2_SECRET_ACCESS_KEY}" \
    -e AWS_DEFAULT_REGION="auto" \
    -v "${BACKUP_DIR}:/backups:ro" \
    amazon/aws-cli:latest \
    s3 cp "/backups/$(basename "${ENC_DUMP}")" "${R2_URI}" --endpoint-url "${R2_ENDPOINT}" --only-show-errors
fi

SIZE_BYTES="$(wc -c < "${ENC_DUMP}" | tr -d ' ')"
echo "[BACKUP] Upload réussi (${SIZE_BYTES} octets) -> ${R2_URI}"

echo "[BACKUP] Nettoyage des archives locales de plus de ${BACKUP_LOCAL_RETENTION_DAYS} jours..."
find "${BACKUP_DIR}" -type f -name 'restomax-*.dump.enc' -mtime +"${BACKUP_LOCAL_RETENTION_DAYS}" -delete

echo "[BACKUP] $(date -u +%FT%TZ) — Terminé avec succès."
