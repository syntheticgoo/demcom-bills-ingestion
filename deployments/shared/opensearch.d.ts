import { Client } from '@opensearch-project/opensearch';
import { BillVector } from './types';
export declare const createOpenSearchClient: (domain: string, region?: string) => Client;
export interface OpenSearchBillDocument {
    bill_id: string;
    congress: number;
    bill_type: string;
    bill_number: number;
    version: string;
    chamber: string;
    title: string;
    summary?: string;
    full_text: string;
    title_vector?: number[];
    summary_vector?: number[];
    content_vector?: number[];
    text_chunks?: Array<{
        chunk_id: number;
        chunk_text: string;
        chunk_vector?: number[];
        section: string;
        start_char: number;
        end_char: number;
    }>;
    sponsor?: {
        bioguide_id?: string;
        name?: string;
        party?: string;
        state?: string;
    };
    introduced_date?: string;
    enacted_date?: string;
    status?: string;
    policy_area?: string;
    subjects?: string[];
    s3_paths?: {
        xml?: string;
        pdf?: string;
        html?: string;
    };
    indexed_at: string;
    last_updated: string;
}
export declare const convertToOpenSearchDocument: (billVector: BillVector, vectors: {
    title?: number[];
    summary?: number[];
    content?: number[];
}, s3Paths?: {
    xml?: string;
}) => OpenSearchBillDocument;
export declare const indexBillDocument: (client: Client, indexName: string, document: OpenSearchBillDocument) => Promise<boolean>;
export declare const createIndex: (client: Client, indexName: string, mappingPath: string) => Promise<boolean>;
export declare const searchBills: (client: Client, indexName: string, query: {
    text?: string;
    vector?: number[];
    filters?: Record<string, any>;
    size?: number;
}) => Promise<any[]>;
//# sourceMappingURL=opensearch.d.ts.map