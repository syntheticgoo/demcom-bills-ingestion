// Shared TypeScript types for the bills ingestion service

export interface BillMetadata {
  congress: number;
  billType: string; // 'hr', 's', 'hres', etc.
  billNumber: number;
  title: string;
  sponsor?: string;
  introducedDate?: string;
  policyArea?: string;
  chamber: 'House' | 'Senate';
  version?: string; // 'ih', 'es', etc. (Introduced in House, Engrossed in Senate)
}

export interface BillContent {
  summary?: string;
  fullText: string;
  constitutionalAuthorityStatement?: string;
}

export interface BillVector {
  key: string; // Unique identifier: e.g., "hr1-119"
  vector: number[]; // 1536-dimensional embedding
  metadata: BillMetadata & {
    // Additional filterable metadata
    updateDate?: string;
    status?: string;
  };
  nonFilterableMetadata: BillContent;
}

export interface GPOBillXML {
  bill: {
    congress: string;
    billType: string;
    billNumber: string;
    title: string;
    sponsor?: {
      name: string;
      bioguideId?: string;
    };
    introducedDate?: string;
    summary?: {
      text: string;
    };
    text: {
      content: string;
    };
    constitutionalAuthorityStatementText?: string;
    policyArea?: {
      name: string;
    };
  };
}

export interface ProcessingResult {
  success: boolean;
  billKey: string;
  vectorCount: number;
  error?: string;
  parsedBill?: {
    metadata: BillMetadata;
    content: BillContent;
    key: string;
  };
}

export interface BatchProcessingStatus {
  totalBills: number;
  processedBills: number;
  failedBills: number;
  errors: string[];
}