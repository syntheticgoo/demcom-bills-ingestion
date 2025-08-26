export declare const getBillKey: (congress: number, billType: string, billNumber: number) => string;
export declare const parseBillKey: (billKey: string) => {
    congress: number;
    billType: string;
    billNumber: number;
};
export declare const mapBillTypeToDisplayName: (billType: string) => string;
export declare const determineChamber: (billType: string) => "House" | "Senate";
export declare const cleanText: (text: string) => string;
export declare const chunkText: (text: string, maxChunkSize?: number) => string[];
export declare const validateBillData: (data: any) => boolean;
export declare const mapStatusCode: (statusCode: string) => string;
export declare const formatDate: (dateStr: string) => string;
export declare const sleep: (ms: number) => Promise<void>;
//# sourceMappingURL=utils.d.ts.map