# Deployment Guide

## Prerequisites

1. **AWS CLI**: Version 2.28+ with S3 vectors support
2. **Node.js**: Version 18+ 
3. **GPO API Key**: Register at [api.data.gov](https://api.data.gov)
4. **AWS Credentials**: Configured with appropriate permissions

## Required AWS Permissions

Your AWS credentials need the following permissions:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "cloudformation:*",
        "lambda:*",
        "iam:*",
        "s3:*",
        "s3vectors:*",
        "bedrock:InvokeModel",
        "states:*",
        "events:*",
        "sns:*"
      ],
      "Resource": "*"
    }
  ]
}
```

## S3 Vector Index Setup

Before deploying, ensure your S3 vector index is configured:

```bash
# Verify vector bucket exists
aws s3vectors list-vector-buckets

# Verify vector index exists  
aws s3vectors list-indexes --vector-bucket-name bills

# Check index configuration
aws s3vectors get-index --vector-bucket-name bills --index-name congressional-bills
```

Expected configuration:
- **Bucket**: `bills`
- **Index**: `congressional-bills`
- **Dimensions**: 1536
- **Distance Metric**: cosine
- **Data Type**: float32

## Deployment Steps

### 1. Local Testing

```bash
# Install dependencies
npm install

# Run unit tests
npm test

# Run local integration tests
node test-local.js
```

### 2. Build and Deploy

```bash
# Deploy to development environment
./deploy.sh dev us-east-1 <your-gpo-api-key>

# Deploy to production environment  
./deploy.sh prod us-east-1 <your-gpo-api-key>
```

### 3. Verification

```bash
# Check CloudFormation stack status
aws cloudformation describe-stacks --stack-name dev-bills-ingestion

# Verify Lambda functions
aws lambda list-functions --query 'Functions[?contains(FunctionName, `bills`)].FunctionName'

# Check Step Functions state machine
aws stepfunctions list-state-machines --query 'stateMachines[?contains(name, `bill`)].name'
```

## Testing the Pipeline

### Manual Step Functions Execution

```bash
# Get state machine ARN
STATE_MACHINE_ARN=$(aws cloudformation describe-stacks \
  --stack-name dev-bills-ingestion \
  --query 'Stacks[0].Outputs[?OutputKey==`StateMachineArn`].OutputValue' \
  --output text)

# Execute with sample data
aws stepfunctions start-execution \
  --state-machine-arn $STATE_MACHINE_ARN \
  --name "test-$(date +%s)" \
  --input file://tests/sample-data/sample-bill.json
```

### Monitor Execution

```bash
# List recent executions
aws stepfunctions list-executions --state-machine-arn $STATE_MACHINE_ARN

# Get execution details
aws stepfunctions describe-execution --execution-arn <execution-arn>
```

## Monitoring and Troubleshooting

### CloudWatch Logs

- **XML Parser**: `/aws/lambda/dev-bills-xml-parser`
- **Embeddings Generator**: `/aws/lambda/dev-bills-embeddings-generator`  
- **Vector Storage**: `/aws/lambda/dev-bills-vector-storage`
- **Step Functions**: `/aws/stepfunctions/dev-bill-processing-workflow`

### Common Issues

1. **Bedrock Access**: Ensure model access is enabled in AWS Console
2. **S3 Vectors Permissions**: Verify IAM roles have s3vectors permissions
3. **GPO API Rate Limits**: Check for 429 errors in logs
4. **Memory Issues**: Increase Lambda memory if processing large bills

### Cost Monitoring

- **Bedrock Embeddings**: ~$0.0001 per 1K tokens
- **Lambda Executions**: ~$0.20 per 1M requests
- **S3 Vectors Storage**: Up to 90% cost savings vs traditional vector DBs
- **Step Functions**: $0.025 per 1K state transitions

## Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `GPO_API_KEY` | Government Publishing Office API key | `your-api-key-here` |
| `EMBEDDING_DIMENSIONS` | Vector dimensions (1536/512/256) | `1536` |
| `VECTOR_BUCKET_NAME` | S3 vector bucket name | `bills` |
| `VECTOR_INDEX_NAME` | S3 vector index name | `congressional-bills` |

## Rollback Procedure

If deployment fails or issues arise:

```bash
# Rollback CloudFormation stack
aws cloudformation cancel-update-stack --stack-name dev-bills-ingestion

# Or delete stack completely
aws cloudformation delete-stack --stack-name dev-bills-ingestion
```

## Production Considerations

1. **Scaling**: Configure Lambda concurrency limits
2. **Monitoring**: Set up CloudWatch alarms for errors
3. **Backup**: S3 vector index is automatically replicated
4. **Security**: Use KMS encryption for sensitive data
5. **Compliance**: Ensure GPO data usage complies with terms