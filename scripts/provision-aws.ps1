# Blanket Run — One-Command $0 Serverless AWS Provisioning (Windows PowerShell)
# Uses local AWS CLI profile 'blanketrun' in ap-south-1. NO secrets stored in git.

param(
  [string]$Profile = "blanketrun",
  [string]$Region = "ap-south-1",
  [string]$StackName = "blanket-run-serverless"
)

$ErrorActionPreference = "Stop"

Write-Host "==> Verifying AWS identity for profile '$Profile' in '$Region'..." -ForegroundColor Cyan
aws sts get-caller-identity --profile $Profile --region $Region
if ($LASTEXITCODE -ne 0) {
  throw "Failed to authenticate with profile '$Profile'."
}

Write-Host "==> Deploying $0 serverless stack '$StackName' (DynamoDB + Lambda + Step Functions + EventBridge)..." -ForegroundColor Cyan
aws cloudformation deploy `
  --template-file "infra/template.yaml" `
  --stack-name $StackName `
  --capabilities CAPABILITY_NAMED_IAM `
  --region $Region `
  --profile $Profile

if ($LASTEXITCODE -ne 0) {
  throw "CloudFormation deploy failed. If you see an explicit deny from a Service Control Policy (SCP), ask your AWS Organization admin to lift the SCP deny or run with an unrestricted AWS profile."
}

Write-Host "==> Packaging and uploading infra/lambda/reroute-handler.mjs..." -ForegroundColor Cyan
$zipPath = Join-Path $env:TEMP "blanket-run-reroute-handler.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
$stageDir = Join-Path $env:TEMP "blanket-run-lambda-stage"
if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
New-Item -ItemType Directory -Path $stageDir | Out-Null
Copy-Item "infra/lambda/reroute-handler.mjs" (Join-Path $stageDir "index.mjs")
Compress-Archive -Path (Join-Path $stageDir "index.mjs") -DestinationPath $zipPath -Force

aws lambda update-function-code `
  --function-name BlanketRunRerouteHandler `
  --zip-file "fileb://$zipPath" `
  --region $Region `
  --profile $Profile | Out-Null

$sfnArn = aws cloudformation describe-stacks `
  --stack-name $StackName `
  --region $Region `
  --profile $Profile `
  --query "Stacks[0].Outputs[?OutputKey=='StateMachineArn'].OutputValue" `
  --output text

Write-Host ""
Write-Host "==> Provisioning complete!" -ForegroundColor Green
Write-Host "    DynamoDB Table   : BlanketRunTable ($Region, PAY_PER_REQUEST)"
Write-Host "    Lambda Function  : BlanketRunRerouteHandler ($Region, nodejs20.x)"
Write-Host "    Step Functions   : $sfnArn"
Write-Host "    EventBridge Rule : BlanketRunRerouteRule (default bus)"
Write-Host ""
Write-Host "Add this to .env.local (never commit .env.local):" -ForegroundColor Yellow
Write-Host "STEP_FUNCTION_ARN=$sfnArn"
