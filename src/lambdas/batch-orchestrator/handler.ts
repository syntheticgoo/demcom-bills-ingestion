// Lambda function to orchestrate batch processing of 119th Congress bills using GPO Bulk Data

import { Context, ScheduledEvent } from 'aws-lambda';
import { S3Client, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import axios from 'axios';
import { getBillKey, sleep, determineChamber } from '../../shared/utils';

const s3Client = new S3Client({ region: process.env.AWS_REGION });
const sfnClient = new SFNClient({ region: process.env.AWS_REGION });

const STEP_FUNCTION_ARN = process.env.STEP_FUNCTION_ARN;
const RAW_DATA_BUCKET = process.env.RAW_DATA_BUCKET || 'bills-raw-data';
const TARGET_CONGRESS = 119;

// GPO Bulk Data URLs for 119th Congress, 1st Session
const BULK_DATA_BASE_URL = `https://www.govinfo.gov/bulkdata/BILLS/${TARGET_CONGRESS}/1`;
const BULK_DATA_JSON_URL = `https://www.govinfo.gov/bulkdata/json/BILLS/${TARGET_CONGRESS}/1`;

// All bill types available in GPO bulk data
const BILL_TYPES = [
  'hconres', // House Concurrent Resolutions
  'hjres',   // House Joint Resolutions  
  'hr',      // House Bills
  'hres',    // House Resolutions
  's',       // Senate Bills
  'sconres', // Senate Concurrent Resolutions
  'sjres',   // Senate Joint Resolutions
  'sres'     // Senate Resolutions
];

interface GPOJsonResponse {
  files: {
    name: string;
    displayLabel: string;
    link: string;
    formattedLastModifiedTime: string;
    size?: string;
    folder: boolean;
  }[];
}

interface BatchProcessingResult {
  totalBills: number;
  processedBills: number;
  failedBills: number;
  errors: string[];
}

export const handler = async (event: ScheduledEvent, context: Context): Promise<BatchProcessingResult> => {
  console.log('Batch Orchestrator Lambda triggered', { eventType: event['detail-type'] || 'scheduled' });
  
  try {
    // Get list of available bills from GPO bulk data directories
    const availableBills = await getBillsFromBulkData();
    console.log(`Found ${availableBills.length} bills for Congress ${TARGET_CONGRESS}`);
    
    // Check which bills are already processed
    const processedBills = await getProcessedBills();
    const billsToProcess = availableBills.filter(bill => !processedBills.has(bill.key));
    
    console.log(`${billsToProcess.length} bills need processing`);
    
    // Process bills in batches
    const result = await processBillsBatch(billsToProcess);
    
    console.log('Batch processing completed', result);
    return result;
  } catch (error) {
    console.error('Batch processing failed', { error: (error as Error).message });
    throw error;
  }
};

interface BillReference {
  key: string;
  congress: number;
  billType: string;
  billNumber: number;
  version: string;
  xmlUrl: string;
  filename: string;
  chamber: 'House' | 'Senate';
  lastModified?: string;
}

async function getAvailableBillTypes(): Promise<string[]> {
  try {
    console.log(`Fetching bill types from ${BULK_DATA_JSON_URL}`);
    
    // Get the session directory listing as JSON
    const response = await axios.get(BULK_DATA_JSON_URL, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'DemCom-Bills-Ingestion/1.0'
      },
      timeout: 30000
    });
    
    const jsonData: GPOJsonResponse = response.data;
    
    if (!jsonData.files) {
      console.warn('No files found in JSON response, using all known bill types');
      return BILL_TYPES;
    }
    
    // Extract bill types from folder entries (files with folder: true)
    const availableTypes: string[] = [];
    
    for (const item of jsonData.files) {
      if (item.folder && BILL_TYPES.includes(item.name)) {
        availableTypes.push(item.name);
      }
    }
    
    if (availableTypes.length === 0) {
      console.warn('No matching bill type folders found, using all known types');
      return BILL_TYPES;
    }
    
    console.log(`Found ${availableTypes.length} bill type directories:`, availableTypes);
    return availableTypes;
    
  } catch (error) {
    console.error('Error fetching bill types from JSON API, using fallback list', { error: (error as Error).message });
    return BILL_TYPES;
  }
}

async function getBillsFromBulkData(): Promise<BillReference[]> {
  const bills: BillReference[] = [];
  
  try {
    // Get list of bill types from the session directory
    const availableBillTypes = await getAvailableBillTypes();
    console.log(`Found ${availableBillTypes.length} bill type directories`);
    
    for (const billType of availableBillTypes) {
      const billTypeJsonUrl = `https://www.govinfo.gov/bulkdata/json/BILLS/${TARGET_CONGRESS}/1/${billType}`;
      console.log(`Fetching bills from ${billTypeJsonUrl}`);
      
      // Get the directory listing for this bill type as JSON
      const response = await axios.get(billTypeJsonUrl, {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'DemCom-Bills-Ingestion/1.0'
        },
        timeout: 30000
      });
      
      const jsonData: GPOJsonResponse = response.data;
      
      if (!jsonData.files) {
        console.warn(`No files found for bill type ${billType}`);
        continue;
      }
      
      // Process each XML file
      for (const file of jsonData.files) {
        // Only process XML files (not folders)
        if (file.folder || !file.name.endsWith('.xml')) continue;
        
        // Parse filename: BILLS-119hr1234ih.xml
        const filenameMatch = file.name.match(/^BILLS-(\d+)([a-z]+)(\d+)([a-z]+)\.xml$/);
        if (!filenameMatch) {
          console.warn(`Could not parse filename: ${file.name}`);
          continue;
        }
        
        const [, congress, billTypeFromFile, billNumber, version] = filenameMatch;
        
        if (parseInt(congress) !== TARGET_CONGRESS) continue;
        if (billTypeFromFile !== billType) continue; // Ensure consistency
        
        const key = getBillKey(TARGET_CONGRESS, billType, parseInt(billNumber));
        const chamber = determineChamber(billType);
        
        bills.push({
          key,
          congress: TARGET_CONGRESS,
          billType,
          billNumber: parseInt(billNumber),
          version,
          xmlUrl: file.link, // Use the direct link from the JSON response
          filename: file.name,
          chamber,
          lastModified: file.formattedLastModifiedTime
        });
      }
      
      console.log(`Found ${jsonData.files.filter(f => !f.folder && f.name.endsWith('.xml')).length} XML files for ${billType}`);
      
      // Rate limiting between directory scrapes
      await sleep(500);
    }
    
    console.log(`Found ${bills.length} bill XML files in bulk data`);
    return bills;
    
  } catch (error) {
    console.error('Error fetching GPO bulk data via JSON API', { error: (error as Error).message });
    throw error;
  }
}

async function getProcessedBills(): Promise<Set<string>> {
  // This would query the S3 vector index to see which bills are already processed
  // For now, we'll check if XML files exist in the raw data bucket
  
  const processedKeys = new Set<string>();
  
  try {
    const listCommand = new ListObjectsV2Command({
      Bucket: RAW_DATA_BUCKET,
      Prefix: `bills/${TARGET_CONGRESS}/`
    });
    
    const response = await s3Client.send(listCommand);
    
    if (response.Contents) {
      for (const object of response.Contents) {
        if (object.Key && object.Key.endsWith('.xml')) {
          // Extract bill key from S3 object key
          const filename = object.Key.split('/').pop();
          if (filename) {
            const billKey = filename.replace('.xml', '');
            processedKeys.add(billKey);
          }
        }
      }
    }
  } catch (error) {
    console.warn('Could not check processed bills, assuming none processed', { 
      error: (error as Error).message 
    });
  }
  
  return processedKeys;
}

async function processBillsBatch(bills: BillReference[]): Promise<BatchProcessingResult> {
  const result: BatchProcessingResult = {
    totalBills: bills.length,
    processedBills: 0,
    failedBills: 0,
    errors: []
  };
  
  // Process bills in smaller batches to avoid overwhelming the system
  const batchSize = 10;
  
  for (let i = 0; i < bills.length; i += batchSize) {
    const batch = bills.slice(i, i + batchSize);
    
    console.log(`Processing batch ${Math.floor(i / batchSize) + 1}/${Math.ceil(bills.length / batchSize)}`);
    
    // Process batch in parallel
    const batchPromises = batch.map(bill => processBill(bill));
    const batchResults = await Promise.allSettled(batchPromises);
    
    // Analyze results
    for (let j = 0; j < batchResults.length; j++) {
      const billResult = batchResults[j];
      const bill = batch[j];
      
      if (billResult.status === 'fulfilled') {
        result.processedBills++;
        console.log(`Successfully queued bill ${bill.key} for processing`);
      } else {
        result.failedBills++;
        const errorMsg = `Failed to process ${bill.key}: ${billResult.reason}`;
        result.errors.push(errorMsg);
        console.error(errorMsg);
      }
    }
    
    // Rate limiting between batches
    if (i + batchSize < bills.length) {
      await sleep(2000); // 2 second delay between batches
    }
  }
  
  return result;
}

async function processBill(bill: BillReference): Promise<void> {
  if (!STEP_FUNCTION_ARN) {
    throw new Error('STEP_FUNCTION_ARN environment variable not set');
  }
  
  // Prepare bill data for Step Functions
  const billData = {
    key: bill.key,
    metadata: {
      congress: bill.congress,
      billType: bill.billType,
      billNumber: bill.billNumber,
      version: bill.version,
      filename: bill.filename,
      chamber: bill.chamber
    },
    sources: {
      xmlUrl: bill.xmlUrl,
      rawDataBucket: RAW_DATA_BUCKET
    }
  };
  
  // Start Step Functions execution
  const executionName = `bill-${bill.key}-${Date.now()}`;
  const input = JSON.stringify(billData);
  
  const command = new StartExecutionCommand({
    stateMachineArn: STEP_FUNCTION_ARN,
    name: executionName,
    input
  });
  
  try {
    await sfnClient.send(command);
    console.log(`Started Step Functions execution for bill ${bill.key}`, { executionName });
  } catch (error) {
    console.error(`Failed to start Step Functions execution for ${bill.key}`, { 
      error: (error as Error).message 
    });
    throw error;
  }
}

