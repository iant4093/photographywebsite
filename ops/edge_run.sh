#!/usr/bin/env bash
# Update the website's CloudFront settings from this repository. Run it yourself
# (AWS CloudShell in the production account works as it is):
#
#   ./ops/edge_run.sh                  look only: shows what would change
#   ./ops/edge_run.sh --apply <ETag>   make that change, with the ETag just shown
#
# It fills in the long argument list of ops/cloudfront_frontend.py from the live
# setup. The ETag ties --apply to the plan you read: if anything changed since,
# it refuses. After an apply it prints the new value for
# ops/ci/frontend_edge_contract.json. It never prints a secret.
set -euo pipefail
set +x
cd "$(dirname "$0")/.."

REGION="us-west-2"
STACK="ian-website"
DISTRIBUTION="$(python3 -c 'import json; print(json.load(open("ops/ci/frontend_edge_contract.json"))["distributionId"])')"
API_ORIGIN="$(python3 -c 'import json; print(json.load(open("ops/frontend_cloudfront_baseline.json"))["api_front_door"]["origin_domain"])')"

etag=""
case "${1:-}" in
    "") ;;
    --apply)
        etag="${2:-}"
        if [[ -z "$etag" ]]; then
            echo "Give the ETag that the look-only run showed: ./ops/edge_run.sh --apply <ETag>" >&2
            exit 1
        fi ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
esac

# Only these fields are read, because an origin's custom header is a secret.
distribution() {
    aws cloudfront get-distribution-config --id "$DISTRIBUTION" --query "$1" --output text
}
account="$(aws sts get-caller-identity --query Account --output text)"
origin_id="$(distribution DistributionConfig.DefaultCacheBehavior.TargetOriginId)"
origin_domain="$(distribution "DistributionConfig.Origins.Items[?Id=='${origin_id}'].DomainName | [0]")"
web_acl="$(distribution DistributionConfig.WebACLId)"
certificate="$(aws apigatewayv2 get-domain-name --region "$REGION" --domain-name "$API_ORIGIN" \
    --query 'DomainNameConfigurations[0].CertificateArn' --output text)"
parameter="$(aws ssm describe-parameters --region "$REGION" \
    --parameter-filters "Key=Name,Option=BeginsWith,Values=/ian-website/" \
    --query "Parameters[?ends_with(Name, '/front-door-config')].Name" --output text)"
for value in "$account" "$origin_id" "$origin_domain" "$web_acl" "$certificate" "$parameter"; do
    if [[ -z "$value" || "$value" == None || "$value" =~ [[:space:]] ]]; then
        echo "Part of the live setup could not be read, so nothing was changed." >&2
        exit 1
    fi
done

arguments=(
    --stack-name "$STACK" --region "$REGION"
    --include-www --include-api-front-door --include-private-media
    --api-certificate-arn "$certificate" --origin-parameter-name "$parameter" --web-acl-arn "$web_acl"
)
if [[ -z "$etag" ]]; then
    python3 ops/cloudfront_frontend.py "${arguments[@]}"
    echo
    echo "If that looks right, run: ./ops/edge_run.sh --apply <the currentETag above>"
    exit 0
fi

python3 ops/cloudfront_frontend.py "${arguments[@]}" --apply \
    --expected-etag "$etag" --expected-account-id "$account" \
    --expected-frontend-origin-id "$origin_id" --expected-frontend-origin-domain "$origin_domain" \
    --expected-api-origin-domain "$API_ORIGIN" --expected-api-certificate-arn "$certificate" \
    --expected-origin-parameter-name "$parameter" --expected-web-acl-arn "$web_acl" \
    --confirm-front-door ADD-SINGLE-API-FRONT-DOOR
echo "Waiting for CloudFront to finish (a few minutes)..."
aws cloudfront wait distribution-deployed --id "$DISTRIBUTION"
workspace="$(mktemp -d)"
aws cloudfront get-distribution --id "$DISTRIBUTION" --output json > "$workspace/distribution.json"
echo "Done. New distributionSha256 for ops/ci/frontend_edge_contract.json:"
python3 -c 'import json, sys; sys.path.insert(0, "ops/ci"); import frontend_edge_posture as p; print(p._digest(p.sanitized_distribution(json.load(open(sys.argv[1])))))' "$workspace/distribution.json"
rm -f "$workspace/distribution.json"
