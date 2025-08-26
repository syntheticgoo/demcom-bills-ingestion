# Congressional Bills S3 Vectors Ingestion Service

[![Linear Issue](https://img.shields.io/badge/Linear-DEM--381-blue)](https://linear.app/housedems/issue/DEM-381/implement-s3-vectors-ingestion-service-for-119th-congress-bills)

A serverless AWS pipeline to ingest congressional bills from GPO bulk data into S3 vector index for semantic search capabilities.

## Overview

This service processes XML files from the Government Publishing Office (GPO) bulk data API, extracts bill text and metadata, generates embeddings using Amazon Bedrock, and stores them in an S3 vector index for fast semantic search.

## Architecture

- **AWS Lambda**: XML parsing and text processing
- **AWS Step Functions**: Workflow orchestration  
- **Amazon Bedrock**: Titan Text Embeddings V2 for vector generation
- **Amazon EventBridge**: Scheduling and event coordination
- **Amazon S3 Vectors**: Vector storage and search

## Project Structure

```
bills-ingestion/
├── src/
│   ├── lambdas/          # Lambda function code
│   ├── stepfunctions/    # Step Functions definitions
│   └── shared/           # Shared utilities and types
├── infrastructure/       # IaC templates
│   ├── cloudformation/   # CloudFormation templates
│   └── terraform/        # Terraform configurations
├── tests/               # Unit and integration tests
└── docs/               # Additional documentation
```

## Target

- **S3 Vector Bucket**: `arn:aws:s3vectors:us-east-1:530134235694:bucket/bills`
- **Vector Index**: `congressional-bills`
- **Congress Scope**: 119th Congress only
- **Data Source**: GPO bulk data XML files

## Development

See individual component README files for setup and deployment instructions.

## Related Services

This service integrates with existing bill processing services in `api-v3/src/services/bill/`.