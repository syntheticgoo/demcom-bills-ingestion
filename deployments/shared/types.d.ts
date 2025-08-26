export interface BillMetadata {
    congress: number;
    billType: string;
    billNumber: number;
    title: string;
    sponsor?: string;
    introducedDate?: string;
    policyArea?: string;
    chamber: 'House' | 'Senate';
    version?: string;
}
export interface BillContent {
    summary?: string;
    fullText: string;
    constitutionalAuthorityStatement?: string;
}
export interface BillVector {
    key: string;
    vector: number[];
    metadata: BillMetadata & {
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
//# sourceMappingURL=types.d.ts.map