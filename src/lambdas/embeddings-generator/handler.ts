// Lambda function to generate embeddings using Amazon Bedrock Titan Text Embeddings V2

import { Context } from 'aws-lambda';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { BillMetadata, BillContent, BillVector } from '../../shared/types';
import { chunkText, sleep } from '../../shared/utils';

const bedrockClient = new BedrockRuntimeClient({ region: process.env.AWS_REGION });

// Titan Text Embeddings V2 model configuration
const TITAN_V2_MODEL_ID = 'amazon.titan-embed-text-v2:0';
const EMBEDDING_DIMENSIONS = parseInt(process.env.EMBEDDING_DIMENSIONS || '1536');
const MAX_INPUT_TOKENS = 8000; // Titan V2 supports up to 8K tokens

interface EmbeddingsRequest {
  key: string;
  metadata: BillMetadata;
  content: BillContent;
}

interface EmbeddingsResponse {
  success: boolean;
  billKey: string;
  vectors: BillVector[];
  error?: string;
}

export const handler = async (event: EmbeddingsRequest, context: Context): Promise<EmbeddingsResponse> => {
  console.log('Embeddings Generator Lambda triggered', { billKey: event.key });
  
  try {
    const vectors = await generateBillEmbeddings(event.key, event.metadata, event.content);
    
    console.log('Generated embeddings', { 
      billKey: event.key, 
      vectorCount: vectors.length,
      dimensions: vectors[0]?.vector.length || 0
    });
    
    return {
      success: true,
      billKey: event.key,
      vectors
    };
  } catch (error) {
    console.error('Error generating embeddings', { billKey: event.key, error: (error as Error).message });
    
    return {
      success: false,
      billKey: event.key,
      vectors: [],
      error: (error as Error).message
    };
  }
};

async function generateBillEmbeddings(
  billKey: string, 
  metadata: BillMetadata, 
  content: BillContent
): Promise<BillVector[]> {
  const vectors: BillVector[] = [];
  
  // Prepare text chunks for embedding
  const textToEmbed = prepareTextForEmbedding(content);
  const chunks = chunkText(textToEmbed, MAX_INPUT_TOKENS);
  
  console.log('Processing text chunks', { billKey, chunkCount: chunks.length });
  
  // Generate embeddings for each chunk
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const chunkKey = chunks.length === 1 ? billKey : `${billKey}-chunk-${i + 1}`;
    
    try {
      const embedding = await generateEmbedding(chunk);
      
      const vector: BillVector = {
        key: chunkKey,
        vector: embedding,
        metadata: {
          ...metadata,
          updateDate: new Date().toISOString().split('T')[0]
        },
        nonFilterableMetadata: {
          fullText: chunk,
          summary: i === 0 ? content.summary : undefined, // Only include summary in first chunk
          constitutionalAuthorityStatement: i === 0 ? content.constitutionalAuthorityStatement : undefined
        }
      };
      
      vectors.push(vector);
      
      // Rate limiting to avoid throttling
      if (i < chunks.length - 1) {
        await sleep(100); // 100ms delay between requests
      }
    } catch (error) {
      console.error('Error generating embedding for chunk', { billKey, chunkIndex: i, error: (error as Error).message });
      throw new Error(`Failed to generate embedding for chunk ${i + 1}: ${(error as Error).message}`);
    }
  }
  
  return vectors;
}

function prepareTextForEmbedding(content: BillContent): string {
  const parts: string[] = [];
  
  // Add summary if available
  if (content.summary) {
    parts.push(`Summary: ${content.summary}`);
  }
  
  // Add constitutional authority statement if available
  if (content.constitutionalAuthorityStatement) {
    parts.push(`Constitutional Authority: ${content.constitutionalAuthorityStatement}`);
  }
  
  // Add full text
  if (content.fullText) {
    parts.push(`Full Text: ${content.fullText}`);
  }
  
  return parts.join('\n\n');
}

async function generateEmbedding(text: string): Promise<number[]> {
  const requestBody = {
    inputText: text,
    dimensions: EMBEDDING_DIMENSIONS,
    normalize: true
  };
  
  const command = new InvokeModelCommand({
    modelId: TITAN_V2_MODEL_ID,
    contentType: 'application/json',
    accept: 'application/json',
    body: JSON.stringify(requestBody)
  });
  
  try {
    const response = await bedrockClient.send(command);
    const responseBody = JSON.parse(response.body?.transformToString() || '{}');
    
    if (!responseBody.embedding || !Array.isArray(responseBody.embedding)) {
      throw new Error('Invalid embedding response from Bedrock');
    }
    
    const embedding = responseBody.embedding;
    
    // Validate embedding dimensions
    if (embedding.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(`Unexpected embedding dimensions: got ${embedding.length}, expected ${EMBEDDING_DIMENSIONS}`);
    }
    
    return embedding;
  } catch (error) {
    console.error('Bedrock API error', { error: (error as Error).message, textLength: text.length });
    
    if ((error as Error).name === 'ThrottlingException') {
      // Exponential backoff for throttling
      await sleep(Math.random() * 1000 + 500);
      return generateEmbedding(text); // Retry once
    }
    
    throw error;
  }
}

// Health check function for monitoring
export const healthCheck = async (): Promise<{ status: string; timestamp: string }> => {
  return {
    status: 'healthy',
    timestamp: new Date().toISOString()
  };
};