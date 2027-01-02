#!/usr/bin/env bash
# Store (or rotate) the Cloudflare deploy token for the museum multiplayer
# Worker in AWS Secrets Manager. Run it yourself in a terminal: it asks for the
# token without echoing it, checks it with Cloudflare, and stores it. The token
# never appears in shell history, the process list, or this script's output.
#
#   CLOUDFLARE_ACCOUNT_ID=<32 hex> ./ops/multiplayer_store_token.sh
#
# Needs the AWS CLI signed in to the production account, and curl.
set -euo pipefail
set +x

REGION="${AWS_REGION:-us-west-2}"
SECRET_NAME="ian-photography/multiplayer/cloudflare-api-token"

account="${CLOUDFLARE_ACCOUNT_ID:-}"
if [[ -z "$account" ]]; then
    read -r -p "Cloudflare account ID (32 hex characters, not secret): " account
fi
if [[ ! "$account" =~ ^[0-9a-f]{32}$ ]]; then
    echo "That does not look like a Cloudflare account ID." >&2
    exit 1
fi

read -r -s -p "Paste the Cloudflare API token (nothing will show), then press Enter: " token
echo
if [[ -z "$token" || "$token" =~ [[:space:]] ]]; then
    echo "No token, or it contains spaces. Nothing was stored." >&2
    exit 1
fi
cleanup() { unset token; }
trap cleanup EXIT

echo "Checking the token with Cloudflare..."
# The header goes in on stdin so the token never reaches the process list.
verify="$(printf 'Authorization: Bearer %s\n' "$token" \
    | curl --silent --show-error --max-time 20 -H @- \
        "https://api.cloudflare.com/client/v4/accounts/${account}/tokens/verify")"
if ! grep -q '"status":"active"' <<<"$verify"; then
    echo "Cloudflare did not accept the token as active for that account. Nothing was stored." >&2
    exit 1
fi
echo "Token is active."

echo "Storing it in AWS Secrets Manager (${REGION}, ${SECRET_NAME})..."
if aws secretsmanager describe-secret --region "$REGION" --secret-id "$SECRET_NAME" >/dev/null 2>&1; then
    printf '%s' "$token" | aws secretsmanager put-secret-value --region "$REGION" \
        --secret-id "$SECRET_NAME" --secret-string file:///dev/stdin >/dev/null
    echo "Updated the existing secret with the new token."
else
    printf '%s' "$token" | aws secretsmanager create-secret --region "$REGION" \
        --name "$SECRET_NAME" \
        --description "Cloudflare Workers deploy token for the museum multiplayer Worker (CI only)" \
        --secret-string file:///dev/stdin \
        --tags Key=Application,Value=IanTruongPhotography Key=Feature,Value=multiplayer >/dev/null
    echo "Created the secret."
fi
echo "Done. You can delete any older token in Cloudflare now."
