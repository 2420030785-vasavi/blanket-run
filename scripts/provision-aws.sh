#!/usr/bin/env bash
set -euo pipefail

PROFILE="${1:-blanketrun}"
REGION="${2:-ap-south-1}"
STACK_NAME="${3:-blanket-run-serverless}"

echo "==> Verifying AWS identity for profile '$PROFILE' in '$REGION'..."
aws sts get-caller-identity --profile "$PROFILE" --region "$REGION"

echo "==> Deploying \$0 serverless stack '$STACK_NAME'..."
aws cloudformation deploy \
  --template-file infra/template.yaml \
  --stack-name "$STACK_NAME" \
  --capabilities CAPABILITY_NAMED_IAM \
  --region "$REGION" \
  --profile "$PROFILE"

echo "==> Packaging and uploading infra/lambda/reroute-handler.mjs..."
TMP_DIR="$(mktemp -d)"
cp infra/lambda/reroute-handler.mjs "$TMP_DIR/index.mjs"
(cd "$TMP_DIR" && zip -q reroute-handler.zip index.mjs)

aws lambda update-function-code \
  --function-name BlanketRunRerouteHandler \
  --zip-file "fileb://$TMP_DIR/reroute-handler.zip" \
  --region "$REGION" \
  --profile "$PROFILE" >/dev/null

rm -rf "$TMP_DIR"

SFN_ARN="$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" \
  --region "$REGION" \
  --profile "$PROFILE" \
  --query "Stacks[0].Outputs[?OutputKey=='StateMachineArn'].OutputValue" \
  --output text)"

echo "==> Provisioning complete!"
echo "STEP_FUNCTION_ARN=$SFN_ARN"
