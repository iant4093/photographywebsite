#!/usr/bin/env bash
# Move the museum deploy token from Secrets Manager, which charges for every
# secret, to Parameter Store, which is free. Run it once yourself (AWS
# CloudShell in the production account works as it is):
#
#   ./ops/multiplayer_token_move.sh
#
# It copies the token, shows the one access change the deploy role needs, and
# asks before making it. The old secret goes only after the role can read the
# new place, and can be restored for 30 days. It stops at anything unexpected;
# releases keep working whichever step it stopped at.
set -euo pipefail
set +x
cd "$(dirname "$0")/.."

export AWS_REGION="us-west-2" AWS_DEFAULT_REGION="us-west-2"
STACK="ian-photography-ci-bootstrap"
NAME="ian-photography/multiplayer/cloudflare-api-token"
ROLE="ian-photography-github-production-multiplayer"

stack_value() {
    aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].$1 | [0]" --output text
}
account="$(aws sts get-caller-identity --query Account --output text)"
bucket="$(stack_value "Outputs[?OutputKey=='ReleaseArtifactBucketName'].OutputValue")"
key="$(stack_value "Parameters[?ParameterKey=='ReleaseArtifactManagedKeyArn'].ParameterValue")"
for value in "$account" "$bucket" "$key"; do
    if [[ -z "$value" || "$value" == None ]]; then
        echo "The bootstrap stack could not be read, so nothing was changed." >&2
        exit 1
    fi
done

./ops/multiplayer_store_token.sh --from-secrets-manager

echo "Preparing the access change..."
# The template is too large to send directly, so it goes through the release bucket.
plan="$(aws cloudformation deploy --stack-name "$STACK" --template-file ops/ci_bootstrap_template.yaml \
    --s3-bucket "$bucket" --s3-prefix bootstrap --kms-key-id "$key" \
    --capabilities CAPABILITY_NAMED_IAM --no-execute-changeset --no-fail-on-empty-changeset)"
change_set="$(grep -Eo 'arn:aws:cloudformation:[^ ]+:changeSet/[^ ]+' <<<"$plan" | head -n 1 || true)"
if [[ -n "$change_set" ]]; then
    changes="$(aws cloudformation describe-change-set --change-set-name "$change_set" \
        --query 'Changes[].ResourceChange.[Action,LogicalResourceId,Replacement]' --output text)"
    if [[ "$changes" != $'Modify\tMultiplayerDeployRole\tFalse' ]]; then
        echo "The change set holds more than the one expected change, so it was not run:" >&2
        echo "$changes" >&2
        exit 1
    fi
    echo "One change: the role $ROLE may also read the new place."
    read -r -p "Type yes to make it: " answer
    if [[ "$answer" != yes ]]; then
        echo "Stopped. The old secret is still in use."
        exit 1
    fi
    aws cloudformation execute-change-set --change-set-name "$change_set"
    aws cloudformation wait stack-update-complete --stack-name "$STACK"
fi

decision="$(aws iam simulate-principal-policy --policy-source-arn "arn:aws:iam::${account}:role/${ROLE}" \
    --action-names ssm:GetParameter --resource-arns "arn:aws:ssm:${AWS_REGION}:${account}:parameter/${NAME}" \
    --query 'EvaluationResults[0].EvalDecision' --output text)"
if [[ "$decision" != allowed ]]; then
    echo "The role can't read the new place yet, so the old secret stays. Run this again in a few minutes." >&2
    exit 1
fi
aws secretsmanager delete-secret --secret-id "$NAME" --recovery-window-in-days 30 >/dev/null
echo "Done. The old secret stops costing now and is removed for good in 30 days."
