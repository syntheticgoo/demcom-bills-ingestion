// Shared utility functions for the bills ingestion service

export const getBillKey = (congress: number, billType: string, billNumber: number): string => {
  return `${billType.toLowerCase()}${billNumber}-${congress}`;
};

export const parseBillKey = (billKey: string): { congress: number; billType: string; billNumber: number } => {
  const [typeAndNumber, congressStr] = billKey.split('-');
  const congress = parseInt(congressStr);
  const billType = typeAndNumber.match(/[a-zA-Z]+/g)?.[0] || '';
  const billNumber = parseInt(typeAndNumber.match(/\d+/g)?.[0] || '0');
  
  return { congress, billType, billNumber };
};

export const mapBillTypeToDisplayName = (billType: string): string => {
  const typeMap: { [key: string]: string } = {
    'hr': 'H.R.',
    'hres': 'H.Res.',
    'hjres': 'H.J.Res.',
    'hconres': 'H.Con.Res.',
    's': 'S.',
    'sres': 'S.Res.',
    'sjres': 'S.J.Res.',
    'sconres': 'S.Con.Res.',
  };
  
  return typeMap[billType.toLowerCase()] || billType.toUpperCase();
};

export const determineChamber = (billType: string): 'House' | 'Senate' => {
  return billType.toLowerCase().startsWith('h') ? 'House' : 'Senate';
};

export const cleanText = (text: string): string => {
  return text
    .replace(/\s+/g, ' ') // Replace multiple whitespace with single space
    .replace(/[^\w\s.,;:!?()-]/g, '') // Remove special characters but keep punctuation
    .trim();
};

export const chunkText = (text: string, maxChunkSize: number = 8000): string[] => {
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 0);
  const chunks: string[] = [];
  let currentChunk = '';
  
  for (const sentence of sentences) {
    const cleanSentence = sentence.trim() + '.';
    
    if (currentChunk.length + cleanSentence.length > maxChunkSize) {
      if (currentChunk.length > 0) {
        chunks.push(currentChunk.trim());
        currentChunk = cleanSentence;
      } else {
        // Single sentence is too long, split by words
        const words = cleanSentence.split(' ');
        let wordChunk = '';
        
        for (const word of words) {
          if (wordChunk.length + word.length + 1 > maxChunkSize) {
            if (wordChunk.length > 0) {
              chunks.push(wordChunk.trim());
              wordChunk = word;
            } else {
              // Single word is too long, just add it
              chunks.push(word);
            }
          } else {
            wordChunk += (wordChunk.length > 0 ? ' ' : '') + word;
          }
        }
        
        if (wordChunk.length > 0) {
          currentChunk = wordChunk;
        }
      }
    } else {
      currentChunk += (currentChunk.length > 0 ? ' ' : '') + cleanSentence;
    }
  }
  
  if (currentChunk.length > 0) {
    chunks.push(currentChunk.trim());
  }
  
  return chunks.filter(chunk => chunk.length > 0);
};

export const validateBillData = (data: any): boolean => {
  return !!(
    data?.congress &&
    data?.billType &&
    data?.billNumber &&
    data?.title &&
    data?.fullText
  );
};

export const mapStatusCode = (statusCode: string): string => {
  const statusMap: { [key: string]: string } = {
    'ih': 'Introduced in House',
    'is': 'Introduced in Senate', 
    'rh': 'Reported in House',
    'rs': 'Reported in Senate',
    'eh': 'Engrossed in House',
    'es': 'Engrossed in Senate',
    'pcs': 'Placed on Calendar Senate',
    'eas': 'Engrossed Amendment Senate',
    'eah': 'Engrossed Amendment House',
    'enr': 'Enrolled',
    'pp': 'Public Print',
    'sc': 'Sponsor Change'
  };
  
  return statusMap[statusCode.toLowerCase()] || statusCode.toUpperCase();
};

export const formatDate = (dateStr: string): string => {
  try {
    return new Date(dateStr).toISOString().split('T')[0];
  } catch {
    return dateStr;
  }
};

export const sleep = (ms: number): Promise<void> => {
  return new Promise(resolve => global.setTimeout(resolve, ms));
};