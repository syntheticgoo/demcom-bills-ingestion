// Lambda function to store bill vectors in S3 vector index
// OpenSearch integration now handled by AWS native S3→OpenSearch pipeline

import { Context } from 'aws-lambda';
import { S3Client } from '@aws-sdk/client-s3';
import { BillVector } from '../../shared/types';
import { sleep } from '../../shared/utils';

// Note: S3 Vectors API is accessed via custom SDK calls since it's in preview
// We'll use the REST API directly via fetch until SDK is fully available

const VECTOR_BUCKET_NAME = process.env.VECTOR_BUCKET_NAME || 'bills';
const VECTOR_INDEX_NAME = process.env.VECTOR_INDEX_NAME || 'congressional-bills';
const AWS_REGION = process.env.AWS_REGION || 'us-east-1';

interface VectorStorageRequest {
  billKey: string;
  vectors: BillVector[];
}

interface VectorStorageResponse {
  success: boolean;
  billKey: string;
  storedVectors: number;
  error?: string;
}

export const handler = async (event: VectorStorageRequest, context: Context): Promise<VectorStorageResponse> => {
  console.log('Vector Storage Lambda triggered', { 
    billKey: event.billKey, 
    vectorCount: event.vectors.length,
    note: 'OpenSearch integration now handled by native S3→OpenSearch pipeline'
  });
  
  try {
    // Store vectors in S3 - OpenSearch sync handled by AWS native integration
    const storedCount = await storeVectorsInS3Index(event.vectors);
    
    console.log('Successfully stored vectors in S3', { 
      billKey: event.billKey, 
      storedVectors: storedCount,
      nextStep: 'AWS OSI pipeline will sync to OpenSearch automatically'
    });
    
    return {
      success: true,
      billKey: event.billKey,
      storedVectors: storedCount
    };
  } catch (error) {
    console.error('Error storing vectors in S3', { billKey: event.billKey, error: (error as Error).message });
    
    return {
      success: false,
      billKey: event.billKey,
      storedVectors: 0,
      error: (error as Error).message
    };
  }
};

async function storeVectorsInS3Index(vectors: BillVector[]): Promise<number> {
  const AWS = await import('@aws-sdk/credential-providers');
  const credentials = await AWS.fromNodeProviderChain()();
  
  // Prepare vectors for S3 Vectors API
  const vectorsToStore = vectors.map(vector => ({
    key: vector.key,
    vector: vector.vector,
    metadata: {
      // Filterable metadata
      ...vector.metadata,
      // Convert all values to strings for S3 Vectors
      congress: vector.metadata.congress.toString(),
      billNumber: vector.metadata.billNumber.toString()
    },
    nonFilterableMetadata: vector.nonFilterableMetadata
  }));
  
  // Store vectors in batches to avoid API limits
  const batchSize = 100; // S3 Vectors typical batch limit
  let storedCount = 0;
  
  for (let i = 0; i < vectorsToStore.length; i += batchSize) {
    const batch = vectorsToStore.slice(i, i + batchSize);
    
    try {
      await putVectorsBatch(batch, credentials);
      storedCount += batch.length;
      
      console.log('Stored vector batch', { batchNumber: Math.floor(i / batchSize) + 1, vectorCount: batch.length });
      
      // Rate limiting between batches
      if (i + batchSize < vectorsToStore.length) {
        await sleep(200);
      }
    } catch (error) {
      console.error('Error storing vector batch', { batchNumber: Math.floor(i / batchSize) + 1, error: (error as Error).message });
      throw error;
    }
  }
  
  return storedCount;
}

async function putVectorsBatch(vectors: any[], credentials: any): Promise<void> {
  const { SignatureV4 } = await import('@smithy/signature-v4');
  const { Sha256 } = await import('@aws-crypto/sha256-js');
  
  const signer = new SignatureV4({
    service: 's3vectors',
    region: AWS_REGION,
    credentials,
    sha256: Sha256
  });
  
  const endpoint = `https://s3vectors.${AWS_REGION}.amazonaws.com`;
  const url = `${endpoint}/${VECTOR_BUCKET_NAME}/indexes/${VECTOR_INDEX_NAME}/vectors`;
  
  const requestBody = JSON.stringify({
    vectors: vectors
  });
  
  const request = {
    method: 'PUT',
    protocol: 'https:',
    hostname: `s3vectors.${AWS_REGION}.amazonaws.com`,
    path: `/${VECTOR_BUCKET_NAME}/indexes/${VECTOR_INDEX_NAME}/vectors`,
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(requestBody).toString(),
      'Host': `s3vectors.${AWS_REGION}.amazonaws.com`
    },
    body: requestBody
  };
  
  const signedRequest = await signer.sign(request);
  
  const response = await fetch(url, {
    method: 'PUT',
    headers: signedRequest.headers,
    body: requestBody
  });
  
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`S3 Vectors API error: ${response.status} ${response.statusText} - ${errorText}`);
  }
  
  const result = await response.json();
  console.log('S3 Vectors API response', result);
}

// Query vectors function for testing and validation
export const queryVectors = async (
  query: string,
  limit: number = 10,
  filters?: Record<string, string>
): Promise<any> => {
  try {
    const AWS = await import('@aws-sdk/credential-providers');
    const credentials = await AWS.fromNodeProviderChain()();
    
    // This would be implemented when we need search functionality
    // For now, just return a placeholder
    console.log('Query vectors placeholder', { query, limit, filters });
    
    return {
      matches: [],
      query,
      limit
    };
  } catch (error) {
    console.error('Error querying vectors', { error: (error as Error).message });
    throw error;
  }
};

// Utility function to delete vectors (for cleanup/updates)
export const deleteVectors = async (vectorKeys: string[]): Promise<number> => {
  try {
    const AWS = await import('@aws-sdk/credential-providers');
    const credentials = await AWS.fromNodeProviderChain()();
    
    // This would use the S3 Vectors delete API
    console.log('Delete vectors placeholder', { vectorKeys });
    
    return vectorKeys.length;
  } catch (error) {
    console.error('Error deleting vectors', { error: (error as Error).message });
    throw error;
  }
};