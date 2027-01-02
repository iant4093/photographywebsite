#!/usr/bin/env bash
# Store (or rotate) the Cloudflare deploy token for the museum multiplayer
# Worker in AWS Parameter Store, which is free. Run it yourself in a terminal: it
# asks for the token without echoing it, checks it with Cloudflare, and stores
# it. The token never appears in shell history, the process list, or this
# script's output.
#
#   CLOUDFLARE_ACCOUNT_ID=<32 hex> ./ops/multiplayer_store_token.sh
#
# With --from-secrets-manager it copies the token from its first home instead of
# asking for it. The old secret is left as it is.
#
# Needs the AWS CLI signed in to the production account, and curl.
set -euo pipefail
set +x

REGION="${AWS_REGION:-us-west-2}"
PARAMETER_NAME="/ian-photography/multiplayer/cloudflare-api-token"
OLD_SECRET_NAME="ian-photography/multiplayer/cloudflare-api-token"

copy=false
case "${1:-}" in
    "") ;;
    --from-secrets-manager) copy=true ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
esac

account="${CLOUDFLARE_ACCOUNT_ID:-}"
if [[ -z "$account" ]]; then
    read -r -p "Cloudflare account ID (32 hex characters, not secret): " account
fi
if [[ ! "$account" =~ ^[0-9a-f]{32}$ ]]; then
    echo "That does not look like a Cloudflare account ID." >&2
    exit 1
fi

if [[ "$copy" == true ]]; then
    token="$(aws secretsmanager get-secret-value --region "$REGION" --secret-id "$OLD_SECRET_NAME" \
        --query SecretString --output text)"
else
    read -r -s -p "Paste the Cloudflare API token (nothing will show), then press Enter: " token
    echo
fi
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

echo "Storing it in AWS Parameter Store (${REGION}, ${PARAMETER_NAME})..."
# Tags can only be given when the parameter is new, and --overwrite only when it is not.
found="$(aws ssm describe-parameters --region "$REGION" \
    --parameter-filters "Key=Name,Values=${PARAMETER_NAME}" --query 'length(Parameters)' --output text)"
if [[ "$found" == 0 ]]; then
    printf '%s' "$token" | aws ssm put-parameter --region "$REGION" \
        --name "$PARAMETER_NAME" --type SecureString --tier Standard \
        --description "Cloudflare Workers deploy token for the museum multiplayer Worker (CI only)" \
        --value file:///dev/stdin \
        --tags Key=Application,Value=IanTruongPhotography Key=Feature,Value=multiplayer >/dev/null
    echo "Created the parameter."
else
    printf '%s' "$token" | aws ssm put-parameter --region "$REGION" \
        --name "$PARAMETER_NAME" --type SecureString --tier Standard --overwrite \
        --value file:///dev/stdin >/dev/null
    echo "Updated the existing parameter with the new token."
fi
if [[ "$copy" == true ]]; then
    echo "Done. Keep the old secret until the deploy role can read the parameter (ops/MULTIPLAYER.md)."
else
    echo "Done. You can delete any older token in Cloudflare now."
fi
