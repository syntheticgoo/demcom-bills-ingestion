// OpenSearch client utilities for congressional bills indexing

import { Client } from '@opensearch-project/opensearch';
import { AwsSigv4Signer } from '@opensearch-project/opensearch/aws';
import { BillMetadata, BillContent, BillVector } from './types';
import { chunkText } from './utils';

// OpenSearch client configuration
export const createOpenSearchClient = (domain: string, region: string = 'us-east-1'): Client => {
  return new Client({
    ...AwsSigv4Signer({
      region,
      service: 'es',
      getCredentials: () => Promise.resolve({
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
        sessionToken: process.env.AWS_SESSION_TOKEN
      })
    }),
    node: `https://${domain}`,
    requestTimeout: 60000
  });
};

// OpenSearch document structure for congressional bills
export interface OpenSearchBillDocument {
  bill_id: string;
  congress: number;
  bill_type: string;
  bill_number: number;
  version: string;
  chamber: string;
  
  // Text content
  title: string;
  summary?: string;
  full_text: string;
  
  // Vector embeddings
  title_vector?: number[];
  summary_vector?: number[];
  content_vector?: number[];
  
  // Text chunks with vectors
  text_chunks?: Array<{
    chunk_id: number;
    chunk_text: string;
    chunk_vector?: number[];
    section: string;
    start_char: number;
    end_char: number;
  }>;
  
  // Metadata
  sponsor?: {
    bioguide_id?: string;
    name?: string;
    party?: string;
    state?: string;
  };
  
  // Dates
  introduced_date?: string;
  enacted_date?: string;
  
  // Status
  status?: string;
  policy_area?: string;
  subjects?: string[];
  
  // Storage references
  s3_paths?: {
    xml?: string;
    pdf?: string;
    html?: string;
  };
  
  // Timestamps
  indexed_at: string;
  last_updated: string;
}

export const convertToOpenSearchDocument = (
  billVector: BillVector,
  vectors: { title?: number[], summary?: number[], content?: number[] },
  s3Paths?: { xml?: string }
): OpenSearchBillDocument => {
  const now = new Date().toISOString();
  
  // Create text chunks with vectors if content is long
  const textChunks = billVector.nonFilterableMetadata.fullText.length > 8000 ? 
    createTextChunks(billVector.nonFilterableMetadata.fullText) : undefined;
  
  return {
    bill_id: billVector.key,
    congress: billVector.metadata.congress,
    bill_type: billVector.metadata.billType,
    bill_number: billVector.metadata.billNumber,
    version: billVector.metadata.version || '',
    chamber: billVector.metadata.chamber,
    
    title: billVector.metadata.title,
    summary: billVector.nonFilterableMetadata.summary,
    full_text: billVector.nonFilterableMetadata.fullText,
    
    title_vector: vectors.title,
    summary_vector: vectors.summary,
    content_vector: vectors.content,
    
    text_chunks: textChunks,
    
    sponsor: billVector.metadata.sponsor ? {
      name: billVector.metadata.sponsor
    } : undefined,
    
    introduced_date: billVector.metadata.introducedDate,
    status: billVector.metadata.status,
    policy_area: billVector.metadata.policyArea,
    
    s3_paths: s3Paths,
    
    indexed_at: now,
    last_updated: now
  };
};

const createTextChunks = (fullText: string, maxChunkSize: number = 8000) => {
  const chunks = chunkText(fullText, maxChunkSize);
  let currentPos = 0;
  
  return chunks.map((chunkText, index) => {
    const startChar = currentPos;
    const endChar = currentPos + chunkText.length;
    currentPos = endChar + 1; // Account for chunk boundaries
    
    return {
      chunk_id: index,
      chunk_text: chunkText,
      section: index === 0 ? 'beginning' : 
               index === chunks.length - 1 ? 'ending' : 
               `section_${index}`,
      start_char: startChar,
      end_char: endChar
    };
  });
};

export const indexBillDocument = async (
  client: Client,
  indexName: string,
  document: OpenSearchBillDocument
): Promise<boolean> => {
  try {
    const response = await client.index({
      index: indexName,
      id: document.bill_id,
      body: document,
      refresh: false // Don't refresh immediately for better performance
    });
    
    console.log(`Successfully indexed bill ${document.bill_id} in OpenSearch`, {
      result: response.body.result,
      version: response.body._version
    });
    
    return true;
  } catch (error) {
    console.error(`Failed to index bill ${document.bill_id} in OpenSearch`, {
      error: (error as Error).message
    });
    return false;
  }
};

export const createIndex = async (
  client: Client,
  indexName: string,
  mappingPath: string
): Promise<boolean> => {
  try {
    // Check if index exists
    const indexExists = await client.indices.exists({ index: indexName });
    
    if (indexExists.body) {
      console.log(`OpenSearch index ${indexName} already exists`);
      return true;
    }
    
    // Read mapping file
    const fs = require('fs');
    const mapping = JSON.parse(fs.readFileSync(mappingPath, 'utf8'));
    
    // Create index with mapping
    const response = await client.indices.create({
      index: indexName,
      body: mapping
    });
    
    console.log(`Successfully created OpenSearch index ${indexName}`, {
      acknowledged: response.body.acknowledged
    });
    
    return true;
  } catch (error) {
    console.error(`Failed to create OpenSearch index ${indexName}`, {
      error: (error as Error).message
    });
    return false;
  }
};

export const searchBills = async (
  client: Client,
  indexName: string,
  query: {
    text?: string;
    vector?: number[];
    filters?: Record<string, any>;
    size?: number;
  }
): Promise<any[]> => {
  try {
    let searchBody: any = {
      size: query.size || 10,
      query: {
        bool: {
          must: [],
          filter: []
        }
      }
    };
    
    // Add text search
    if (query.text) {
      searchBody.query.bool.must.push({
        multi_match: {
          query: query.text,
          fields: ['title^3', 'summary^2', 'full_text'],
          type: 'best_fields',
          fuzziness: 'AUTO'
        }
      });
    }
    
    // Add vector search
    if (query.vector) {
      searchBody.query.bool.must.push({
        knn: {
          content_vector: {
            vector: query.vector,
            k: query.size || 10
          }
        }
      });
    }
    
    // Add filters
    if (query.filters) {
      Object.entries(query.filters).forEach(([field, value]) => {
        searchBody.query.bool.filter.push({
          term: { [field]: value }
        });
      });
    }
    
    const response = await client.search({
      index: indexName,
      body: searchBody
    });
    
    return response.body.hits.hits.map((hit: any) => ({
      id: hit._id,
      score: hit._score,
      source: hit._source
    }));
    
  } catch (error) {
    console.error('OpenSearch query failed', {
      error: (error as Error).message
    });
    return [];
  }
};