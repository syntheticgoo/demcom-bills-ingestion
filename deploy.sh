#!/bin/bash

# Congressional Bills S3 Vectors Ingestion Service Deployment Script

set -e

ENVIRONMENT=${1:-dev}
REGION=${2:-us-east-1}

if [ -z "$ENVIRONMENT" ] || [ -z "$REGION" ]; then
    echo "Usage: $0 <environment> <region>"
    echo "Example: $0 dev us-east-1"
    exit 1
fi

echo "🚀 Deploying Bills Ingestion Service"
echo "Environment: $ENVIRONMENT"
echo "Region: $REGION"
echo ""

# Build TypeScript
echo "📦 Building TypeScript..."
npm run build

# Package Lambda functions with dependencies
echo "📦 Packaging Lambda functions with node_modules..."
mkdir -p dist/lambda-packages

# Function to package Lambda with dependencies
package_lambda() {
  local func_name=$1
  local func_dir="dist/lambdas/$func_name"
  local package_dir="dist/lambda-packages/$func_name-temp"
  
  echo "   📦 Packaging $func_name..."
  
  # Create temp directory and copy compiled code with proper structure
  mkdir -p "$package_dir"
  
  # Copy the Lambda function files
  cp -r "$func_dir"/* "$package_dir/"
  
  # Copy shared utilities to maintain import path structure
  mkdir -p "$package_dir/shared"
  cp -r dist/shared/* "$package_dir/shared/"
  
  # Install only production dependencies in package directory
  cp package.json "$package_dir/"
  cd "$package_dir"
  npm install --production --silent
  cd - > /dev/null
  
  # Create zip package
  cd "$package_dir"
  zip -r "../$func_name.zip" . -q
  cd - > /dev/null
  
  # Cleanup temp directory
  rm -rf "$package_dir"
}

# Package all Lambda functions
package_lambda "xml-parser"
package_lambda "embeddings-generator"
package_lambda "vector-storage"
package_lambda "batch-orchestrator"

# Upload Lambda packages to S3
echo "☁️ Uploading Lambda packages..."
DEPLOYMENT_BUCKET="bills-deployment-$ENVIRONMENT-$(aws sts get-caller-identity --query Account --output text)"

# Create deployment bucket if it doesn't exist
aws s3 mb s3://$DEPLOYMENT_BUCKET --region $REGION 2>/dev/null || true

aws s3 cp dist/lambda-packages/ s3://$DEPLOYMENT_BUCKET/lambda-packages/ --recursive

# Deploy CloudFormation stack
echo "☁️ Deploying CloudFormation stack..."
aws cloudformation deploy \
  --template-file infrastructure/cloudformation/bills-ingestion-stack.yaml \
  --stack-name "$ENVIRONMENT-bills-ingestion" \
  --region $REGION \
  --parameter-overrides \
    Environment=$ENVIRONMENT \
    ProjectName=bills-ingestion \
    Owner=demcom-team \
  --capabilities CAPABILITY_NAMED_IAM \
  --no-fail-on-empty-changeset \
  --tags \
    Project=bills-ingestion \
    Environment=$ENVIRONMENT \
    Owner=demcom-team \
    Component=infrastructure \
    Purpose=congressional-bills-vector-ingestion \
    LinearTicket=DEM-381 \
    CostCenter=infrastructure \
    DeployedBy="$(whoami)" \
    DeployedAt="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# Update Lambda function code with tagging
echo "🔄 Updating Lambda function code..."

# Define Lambda functions to update
LAMBDA_FUNCTIONS='xml-parser:XML parsing and data extraction|embeddings-generator:Bedrock embeddings generation|vector-storage:S3 vectors storage operations|batch-orchestrator:Batch processing orchestration'

IFS='|' read -ra FUNCS <<< "$LAMBDA_FUNCTIONS"
for func_pair in "${FUNCS[@]}"; do
  IFS=':' read -ra PARTS <<< "$func_pair"
  func_suffix="${PARTS[0]}"
  FUNC_PURPOSE="${PARTS[1]}"
  FUNC_NAME="$ENVIRONMENT-bills-$func_suffix"
  
  echo "📦 Updating $FUNC_NAME..."
  
  # Update function code
  aws lambda update-function-code \
    --function-name "$FUNC_NAME" \
    --s3-bucket $DEPLOYMENT_BUCKET \
    --s3-key "lambda-packages/$func_suffix.zip" \
    --region $REGION
  
  # Add tags to Lambda function
  aws lambda tag-resource \
    --resource "$FUNC_NAME" \
    --tags \
      Project=bills-ingestion,\
      Environment=$ENVIRONMENT,\
      Owner=demcom-team,\
      Component=lambda,\
      Purpose="$FUNC_PURPOSE",\
      LinearTicket=DEM-381,\
      CostCenter=compute,\
      DeployedBy="$(whoami)",\
      DeployedAt="$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    --region $REGION 2>/dev/null || echo "   ⚠️ Tagging may not be supported or function not found"
done

echo "✅ Deployment completed successfully!"
echo ""
echo "📋 Stack Outputs:"
aws cloudformation describe-stacks \
  --stack-name "$ENVIRONMENT-bills-ingestion" \
  --region $REGION \
  --query 'Stacks[0].Outputs[*].[OutputKey,OutputValue]' \
  --output table

echo ""
echo "🎯 Next Steps:"
echo "1. Verify S3 vector bucket and index are properly configured"
echo "2. Test the Step Functions workflow manually"
echo "3. Monitor CloudWatch logs for any issues"
echo "4. Set up SNS subscriptions for processing notifications"