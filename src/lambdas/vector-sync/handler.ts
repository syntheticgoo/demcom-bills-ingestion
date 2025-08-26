// Lambda function to sync vectors from S3 Vectors to OpenSearch Serverless
// This provides the integration until AWS native OSI s3_vectors source is available

import { Context } from 'aws-lambda';
import { Client } from '@opensearch-project/opensearch';
import { AwsSigv4Signer } from '@opensearch-project/opensearch/aws';
import { BillVector } from '../../shared/types';
import { sleep } from '../../shared/utils';

const OPENSEARCH_ENDPOINT = process.env.OPENSEARCH_ENDPOINT || '';
const OPENSEARCH_INDEX = process.env.OPENSEARCH_INDEX || 'congressional-bills-v1';
const AWS_REGION = process.env.AWS_REGION || 'us-east-1';
const VECTOR_BUCKET_NAME = process.env.VECTOR_BUCKET_NAME || 'bills';
const VECTOR_INDEX_NAME = process.env.VECTOR_INDEX_NAME || 'congressional-bills';

interface VectorSyncRequest {
  billKeys?: string[]; // Sync specific bills, or all if not provided
  batchSize?: number;
  dryRun?: boolean;
}

interface VectorSyncResponse {
  success: boolean;
  syncedVectors: number;
  failedVectors: number;
  errors: string[];
  billsProcessed: string[];
}

// Create OpenSearch client with AWS Sigv4 signing for Serverless
const createOpenSearchClient = (): Client => {
  return new Client({
    ...AwsSigv4Signer({
      region: AWS_REGION,
      service: 'aoss', // OpenSearch Serverless
      getCredentials: () => import('@aws-sdk/credential-providers').then(({ fromNodeProviderChain }) => fromNodeProviderChain()())
    }),
    node: OPENSEARCH_ENDPOINT,
    requestTimeout: 60000
  });
};

export const handler = async (event: VectorSyncRequest, context: Context): Promise<VectorSyncResponse> => {
  console.log('Vector Sync Lambda triggered', { 
    billKeys: event.billKeys?.length || 'all',
    batchSize: event.batchSize || 50,
    dryRun: event.dryRun || false
  });

  const response: VectorSyncResponse = {
    success: false,
    syncedVectors: 0,
    failedVectors: 0,
    errors: [],
    billsProcessed: []
  };

  try {
    // Initialize OpenSearch client
    const osClient = createOpenSearchClient();
    
    // Ensure the index exists
    await ensureIndexExists(osClient);
    
    // Get vectors from S3 Vectors
    const vectorsToSync = await getVectorsFromS3(event.billKeys);
    console.log(`Found ${vectorsToSync.length} vectors to sync`);

    if (event.dryRun) {
      console.log('Dry run mode - would sync these bill keys:', vectorsToSync.map(v => v.key));
      return {
        ...response,
        success: true,
        syncedVectors: vectorsToSync.length,
        billsProcessed: vectorsToSync.map(v => v.key)
      };
    }

    // Sync vectors in batches
    const batchSize = event.batchSize || 50;
    for (let i = 0; i < vectorsToSync.length; i += batchSize) {
      const batch = vectorsToSync.slice(i, i + batchSize);
      
      console.log(`Syncing batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(vectorsToSync.length / batchSize)}`);
      
      const batchResults = await syncVectorsBatch(osClient, batch);
      
      response.syncedVectors += batchResults.synced;
      response.failedVectors += batchResults.failed;
      response.errors.push(...batchResults.errors);
      response.billsProcessed.push(...batchResults.processed);

      // Rate limiting between batches
      if (i + batchSize < vectorsToSync.length) {
        await sleep(1000);
      }
    }

    response.success = response.failedVectors === 0;
    
    console.log('Vector sync completed', {
      syncedVectors: response.syncedVectors,
      failedVectors: response.failedVectors,
      totalProcessed: response.billsProcessed.length
    });

    return response;

  } catch (error) {
    console.error('Error in vector sync', { error: (error as Error).message });
    
    return {
      ...response,
      success: false,
      errors: [(error as Error).message]
    };
  }
};

async function getVectorsFromS3(billKeys?: string[]): Promise<BillVector[]> {
  // Use S3 Vectors API to get vectors
  const AWS = await import('@aws-sdk/credential-providers');
  const credentials = await AWS.fromNodeProviderChain()();
  
  try {
    // If specific bill keys provided, get those vectors
    if (billKeys && billKeys.length > 0) {
      return await getSpecificVectors(credentials, billKeys);
    }
    
    // Otherwise, list all vectors in the index
    return await listAllVectors(credentials);
    
  } catch (error) {
    console.error('Error getting vectors from S3 Vectors', { error: (error as Error).message });
    throw error;
  }
}

async function getSpecificVectors(credentials: any, billKeys: string[]): Promise<BillVector[]> {
  const { SignatureV4 } = await import('@smithy/signature-v4');
  const { Sha256 } = await import('@aws-crypto/sha256-js');
  
  const signer = new SignatureV4({
    service: 's3vectors',
    region: AWS_REGION,
    credentials,
    sha256: Sha256
  });

  const vectors: BillVector[] = [];
  
  // Get vectors in batches to avoid API limits
  const batchSize = 100;
  for (let i = 0; i < billKeys.length; i += batchSize) {
    const batch = billKeys.slice(i, i + batchSize);
    
    try {
      const batchVectors = await getVectorsBatch(signer, batch);
      vectors.push(...batchVectors);
    } catch (error) {
      console.warn(`Failed to get batch of vectors`, { batch, error: (error as Error).message });
    }
    
    // Rate limiting
    if (i + batchSize < billKeys.length) {
      await sleep(200);
    }
  }
  
  return vectors;
}

async function getVectorsBatch(signer: any, vectorKeys: string[]): Promise<BillVector[]> {
  const endpoint = `https://s3vectors.${AWS_REGION}.amazonaws.com`;
  const url = `${endpoint}/${VECTOR_BUCKET_NAME}/indexes/${VECTOR_INDEX_NAME}/vectors`;
  
  const requestBody = JSON.stringify({
    keys: vectorKeys
  });
  
  const request = {
    method: 'POST',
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
    method: 'POST',
    headers: signedRequest.headers,
    body: requestBody
  });
  
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`S3 Vectors API error: ${response.status} ${response.statusText} - ${errorText}`);
  }
  
  const result: any = await response.json();
  return result.vectors || [];
}

async function listAllVectors(credentials: any): Promise<BillVector[]> {
  const { SignatureV4 } = await import('@smithy/signature-v4');
  const { Sha256 } = await import('@aws-crypto/sha256-js');
  
  const signer = new SignatureV4({
    service: 's3vectors',
    region: AWS_REGION,
    credentials,
    sha256: Sha256
  });

  const vectors: BillVector[] = [];
  let nextToken: string | undefined;
  
  do {
    try {
      const batch = await listVectorsBatch(signer, nextToken);
      vectors.push(...batch.vectors);
      nextToken = batch.nextToken;
      
      console.log(`Listed ${batch.vectors.length} vectors, total so far: ${vectors.length}`);
      
      // Rate limiting
      await sleep(200);
      
    } catch (error) {
      console.error('Error listing vectors batch', { error: (error as Error).message });
      break;
    }
  } while (nextToken);
  
  return vectors;
}

async function listVectorsBatch(signer: any, nextToken?: string): Promise<{ vectors: BillVector[], nextToken?: string }> {
  const endpoint = `https://s3vectors.${AWS_REGION}.amazonaws.com`;
  let url = `${endpoint}/${VECTOR_BUCKET_NAME}/indexes/${VECTOR_INDEX_NAME}/vectors`;
  
  if (nextToken) {
    url += `?nextToken=${encodeURIComponent(nextToken)}`;
  }
  
  const request = {
    method: 'GET',
    protocol: 'https:',
    hostname: `s3vectors.${AWS_REGION}.amazonaws.com`,
    path: `/${VECTOR_BUCKET_NAME}/indexes/${VECTOR_INDEX_NAME}/vectors` + (nextToken ? `?nextToken=${encodeURIComponent(nextToken)}` : ''),
    headers: {
      'Host': `s3vectors.${AWS_REGION}.amazonaws.com`
    }
  };
  
  const signedRequest = await signer.sign(request);
  
  const response = await fetch(url, {
    method: 'GET',
    headers: signedRequest.headers
  });
  
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`S3 Vectors API error: ${response.status} ${response.statusText} - ${errorText}`);
  }
  
  const result: any = await response.json();
  return {
    vectors: result.vectors || [],
    nextToken: result.nextToken
  };
}

async function syncVectorsBatch(osClient: Client, vectors: BillVector[]): Promise<{synced: number, failed: number, errors: string[], processed: string[]}> {
  const result = {
    synced: 0,
    failed: 0,
    errors: [] as string[],
    processed: [] as string[]
  };

  // Prepare bulk operations for OpenSearch
  const bulkBody: any[] = [];
  
  for (const vector of vectors) {
    // Index operation
    bulkBody.push({
      index: {
        _index: OPENSEARCH_INDEX,
        _id: vector.key
      }
    });
    
    // Document body - convert BillVector to OpenSearch document
    bulkBody.push({
      bill_id: vector.key,
      congress: vector.metadata.congress,
      bill_type: vector.metadata.billType,
      bill_number: vector.metadata.billNumber,
      version: vector.metadata.version,
      chamber: vector.metadata.chamber,
      title: vector.metadata.title,
      sponsor: vector.metadata.sponsor,
      introduced_date: vector.metadata.introducedDate,
      policy_area: vector.metadata.policyArea,
      status: vector.metadata.status,
      
      // Vector field for semantic search
      title_vector: vector.vector,
      
      // Text content
      full_text: vector.nonFilterableMetadata.fullText,
      summary: vector.nonFilterableMetadata.summary,
      
      // Timestamps
      indexed_at: new Date().toISOString(),
      last_updated: new Date().toISOString()
    });
  }

  try {
    console.log(`Sending bulk request for ${vectors.length} vectors`);
    
    const bulkResponse = await osClient.bulk({
      body: bulkBody,
      refresh: false // Don't refresh immediately for better performance
    });

    // Process bulk response
    const items = bulkResponse.body.items || [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const vector = vectors[i];
      
      if (item.index && item.index.error) {
        result.failed++;
        result.errors.push(`Failed to index ${vector.key}: ${JSON.stringify(item.index.error)}`);
      } else {
        result.synced++;
      }
      
      result.processed.push(vector.key);
    }

    console.log(`Bulk operation completed: ${result.synced} synced, ${result.failed} failed`);
    
  } catch (error) {
    console.error('Bulk operation failed', { error: (error as Error).message });
    
    // Mark all as failed
    result.failed = vectors.length;
    result.errors.push(`Bulk operation failed: ${(error as Error).message}`);
    result.processed = vectors.map(v => v.key);
  }

  return result;
}

async function ensureIndexExists(osClient: Client): Promise<void> {
  try {
    const indexExists = await osClient.indices.exists({ index: OPENSEARCH_INDEX });
    
    if (!indexExists.body) {
      console.log(`Creating OpenSearch index: ${OPENSEARCH_INDEX}`);
      
      // Create index with vector search mapping
      await osClient.indices.create({
        index: OPENSEARCH_INDEX,
        body: {
          settings: {
            index: {
              knn: true, // Enable k-NN search
              "knn.algo_param.ef_search": 512
            }
          },
          mappings: {
            properties: {
              bill_id: { type: 'keyword' },
              congress: { type: 'integer' },
              bill_type: { type: 'keyword' },
              bill_number: { type: 'integer' },
              version: { type: 'keyword' },
              chamber: { type: 'keyword' },
              title: { 
                type: 'text',
                analyzer: 'standard'
              },
              sponsor: { type: 'text' },
              introduced_date: { type: 'date' },
              policy_area: { type: 'keyword' },
              status: { type: 'keyword' },
              
              // Vector field for semantic search (1536 dimensions for Titan V2)
              title_vector: {
                type: 'knn_vector',
                dimension: 1536,
                method: {
                  name: 'hnsw',
                  space_type: 'cosinesimil',
                  engine: 'nmslib',
                  parameters: {
                    ef_construction: 512,
                    m: 16
                  }
                }
              },
              
              // Text content
              full_text: { 
                type: 'text',
                analyzer: 'standard'
              },
              summary: { 
                type: 'text',
                analyzer: 'standard'
              },
              
              // Timestamps
              indexed_at: { type: 'date' },
              last_updated: { type: 'date' }
            }
          }
        }
      });
      
      console.log(`Successfully created index: ${OPENSEARCH_INDEX}`);
    } else {
      console.log(`Index ${OPENSEARCH_INDEX} already exists`);
    }
    
  } catch (error) {
    console.error('Error ensuring index exists', { error: (error as Error).message });
    throw error;
  }
}

// Utility function to trigger sync for specific bills (can be called by other services)
export const syncSpecificBills = async (billKeys: string[]): Promise<VectorSyncResponse> => {
  return handler({ billKeys }, {} as Context);
};

// Utility function for full sync (can be scheduled)
export const fullSync = async (): Promise<VectorSyncResponse> => {
  return handler({ batchSize: 100 }, {} as Context);
};