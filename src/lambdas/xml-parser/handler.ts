// Lambda function to download GPO bill ZIP files and extract structured data

import { Context } from 'aws-lambda';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { parseString } from 'xml2js';
import { promisify } from 'util';
import axios from 'axios';
// Removed adm-zip dependency - no longer needed for direct XML downloads
import { BillMetadata, BillContent, ProcessingResult } from '../../shared/types';
import { getBillKey, determineChamber, cleanText, formatDate, mapStatusCode } from '../../shared/utils';

const s3Client = new S3Client({ region: process.env.AWS_REGION });
const parseXML = promisify(parseString);

interface BillProcessingEvent {
  key: string;
  metadata: {
    congress: number;
    billType: string;
    billNumber: number;
    version: string;
    filename: string;
    chamber: string;
  };
  sources: {
    xmlUrl: string;
    rawDataBucket: string;
  };
}

interface ParsedBill {
  metadata: BillMetadata;
  content: BillContent;
  key: string;
}

export const handler = async (event: BillProcessingEvent, context: Context): Promise<ProcessingResult> => {
  console.log('XML Parser Lambda triggered', { billKey: event.key, xmlUrl: event.sources.xmlUrl });
  
  try {
    // Download XML file directly
    const xmlContent = await downloadXML(event.sources.xmlUrl);
    
    // Parse the XML content
    const parsedBill = await parseXMLContent(xmlContent, event);
    
    // Store raw XML in S3 for backup
    await storeRawXML(event.sources.rawDataBucket, event.key, xmlContent);
    
    console.log('Successfully parsed bill', {
      key: parsedBill.key,
      title: parsedBill.metadata.title?.substring(0, 100) + '...',
      textLength: parsedBill.content.fullText.length
    });
    
    return {
      success: true,
      billKey: parsedBill.key,
      vectorCount: 1,
      parsedBill
    };
    
  } catch (error) {
    console.error('Error processing XML file', { 
      billKey: event.key, 
      error: (error as Error).message 
    });
    
    return {
      success: false,
      billKey: event.key,
      vectorCount: 0,
      error: (error as Error).message
    };
  }
};

async function downloadXML(xmlUrl: string): Promise<string> {
  try {
    console.log('Downloading XML file', { xmlUrl });
    
    // Download XML file directly
    const response = await axios.get(xmlUrl, {
      responseType: 'text',
      timeout: 60000, // 60 second timeout
      headers: {
        'User-Agent': 'DemCom-Bills-Ingestion/1.0',
        'Accept': 'application/xml, text/xml, */*'
      }
    });
    
    console.log('Downloaded XML file', { 
      size: response.data.length,
      contentType: response.headers['content-type']
    });
    
    const xmlContent = response.data;
    
    if (!xmlContent || xmlContent.length === 0) {
      throw new Error('Empty XML content');
    }
    
    // Basic validation that we got XML content
    if (!xmlContent.trim().startsWith('<?xml') && !xmlContent.trim().startsWith('<')) {
      throw new Error('Response does not appear to be XML content');
    }
    
    return xmlContent;
    
  } catch (error) {
    console.error('Error downloading XML file', { xmlUrl, error: (error as Error).message });
    throw error;
  }
}

async function parseXMLContent(xmlContent: string, event: BillProcessingEvent): Promise<ParsedBill> {
  try {
    // Parse XML content
    const parsedXML: any = await parseXML(xmlContent);
    
    // Extract bill data from XML structure
    const billData = extractBillData(parsedXML);
    
    const metadata: BillMetadata = {
      congress: parseInt(billData.congress) || event.metadata.congress,
      billType: billData.billType || event.metadata.billType,
      billNumber: parseInt(billData.billNumber) || event.metadata.billNumber,
      title: billData.title || 'Untitled Bill',
      sponsor: billData.sponsor?.name,
      introducedDate: billData.introducedDate ? formatDate(billData.introducedDate) : undefined,
      policyArea: billData.policyArea?.name,
      chamber: event.metadata.chamber as 'House' | 'Senate',
      version: event.metadata.version
    };
    
    const content: BillContent = {
      fullText: cleanText(billData.fullText || ''),
      summary: billData.summary ? cleanText(billData.summary) : undefined,
      constitutionalAuthorityStatement: billData.constitutionalAuthorityStatement ? 
        cleanText(billData.constitutionalAuthorityStatement) : undefined
    };
    
    return {
      metadata,
      content,
      key: event.key
    };
    
  } catch (error) {
    console.error('Error parsing XML content', { error: (error as Error).message });
    throw error;
  }
}

async function storeRawXML(bucket: string, billKey: string, xmlContent: string): Promise<void> {
  try {
    const key = `bills/xml/${billKey}.xml`;
    
    await s3Client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: xmlContent,
      ContentType: 'application/xml'
    }));
    
    console.log('Stored raw XML', { bucket, key });
    
  } catch (error) {
    console.warn('Could not store raw XML', { error: (error as Error).message });
    // Don't throw - this is not critical for the pipeline
  }
}

function extractBillData(parsedXML: any): any {
  // Navigate the GPO XML structure to extract bill information
  // Based on actual GPO bill XML format analysis
  
  const bill = parsedXML?.bill;
  
  if (!bill) {
    throw new Error('No bill element found in XML');
  }
  
  // Extract from metadata/dublinCore section
  const metadata = bill.metadata?.[0] || {};
  const dublinCore = metadata.dublinCore?.[0] || {};
  
  // Extract title from dublinCore
  const title = dublinCore['dc:title']?.[0] || 
               bill.form?.[0]?.['official-title']?.[0] ||
               'Untitled Bill';
  
  // Extract congress and session info
  const congress = bill.form?.[0]?.congress?.[0] || 
                  bill.congress?.[0] ||
                  '119';
  
  const session = bill.form?.[0]?.session?.[0] || '1st';
  
  // Extract bill number from legis-num - handle both text content and object structure
  const legisNumElement = bill.form?.[0]?.['legis-num']?.[0];
  const legisNum = typeof legisNumElement === 'string' 
    ? legisNumElement 
    : (legisNumElement?._ || String(legisNumElement) || '');
  const billNumberMatch = legisNum.match(/([A-Z]+)\.\s*([A-Z]+\.\s*)?([0-9]+)/);
  const billNumber = billNumberMatch ? billNumberMatch[3] : '';
  const billTypeFromNum = legisNum.toLowerCase().includes('h.r.') ? 'hr' : 
                         legisNum.toLowerCase().includes('h.res.') ? 'hres' :
                         legisNum.toLowerCase().includes('h.j.res.') ? 'hjres' :
                         legisNum.toLowerCase().includes('h.con.res.') ? 'hconres' :
                         legisNum.toLowerCase().includes('s.res.') ? 'sres' :
                         legisNum.toLowerCase().includes('s.j.res.') ? 'sjres' :
                         legisNum.toLowerCase().includes('s.con.res.') ? 'sconres' :
                         legisNum.toLowerCase().includes('s.') ? 's' : '';
  
  // Extract sponsor information
  let sponsor = undefined;
  const sponsorElement = bill.form?.[0]?.sponsor?.[0];
  if (sponsorElement && typeof sponsorElement === 'string') {
    sponsor = { name: sponsorElement };
  }
  
  // Extract introduced date from action-date
  const introducedDate = bill.form?.[0]?.['action-date']?.[0]?.['$']?.date ||
                        bill.form?.[0]?.['action-date']?.[0] ||
                        dublinCore['dc:date']?.[0];
  
  // Extract full text from legis-body
  let fullText = '';
  if (bill['legis-body']) {
    fullText = extractTextContent(bill['legis-body']);
  } else if (bill.resolution) {
    fullText = extractTextContent(bill.resolution);
  }
  
  // If no body text found, try to extract from any text content
  if (!fullText && bill.text) {
    fullText = extractTextContent(bill.text);
  }
  
  // Extract summary (if present)
  const summary = bill.summary?.[0]?.text?.[0] || 
                 bill['official-title']?.[0] ||
                 undefined;
  
  // Extract committee information
  const committee = bill.form?.[0]?.['committee-name']?.[0];
  
  // Constitutional authority statement (mainly for House bills)
  const constitutionalAuthorityStatement = bill.form?.[0]?.['constitutional-authority-statement']?.[0] ||
                                          bill['constitutional-authority-statement']?.[0];
  
  return {
    congress: congress.toString().replace(/\D/g, ''), // Extract numbers only
    billType: billTypeFromNum,
    billNumber: billNumber,
    title: cleanText(title),
    fullText: cleanText(fullText),
    summary: summary ? cleanText(summary) : undefined,
    sponsor: sponsor,
    introducedDate: introducedDate,
    committee: committee,
    session: session,
    legisNum: legisNum,
    constitutionalAuthorityStatement: constitutionalAuthorityStatement ? cleanText(constitutionalAuthorityStatement) : undefined
  };
}

function extractTextContent(textElement: any): string {
  if (typeof textElement === 'string') {
    return textElement;
  }
  
  if (Array.isArray(textElement)) {
    return textElement.map(extractTextContent).join(' ');
  }
  
  if (typeof textElement === 'object' && textElement !== null) {
    let text = '';
    
    // Handle GPO-specific XML structure
    // Check for section elements
    if (textElement.section) {
      text += extractTextContent(textElement.section);
    }
    
    // Check for enumerated sections
    if (textElement['enum']) {
      text += extractTextContent(textElement['enum']) + ' ';
    }
    
    // Check for headers
    if (textElement.header) {
      text += extractTextContent(textElement.header) + ' ';
    }
    
    // Check for text content
    if (textElement.text) {
      text += extractTextContent(textElement.text);
    }
    
    // Check for paragraph elements
    if (textElement.paragraph) {
      text += extractTextContent(textElement.paragraph);
    }
    
    // Check for quoted blocks
    if (textElement['quoted-block']) {
      text += extractTextContent(textElement['quoted-block']);
    }
    
    // Check for subsections
    if (textElement.subsection) {
      text += extractTextContent(textElement.subsection);
    }
    
    // Check for clause elements  
    if (textElement.clause) {
      text += extractTextContent(textElement.clause);
    }
    
    // Check for subclause elements
    if (textElement.subclause) {
      text += extractTextContent(textElement.subclause);
    }
    
    // Check for item elements (list items)
    if (textElement.item) {
      text += extractTextContent(textElement.item);
    }
    
    // Check for subitem elements
    if (textElement.subitem) {
      text += extractTextContent(textElement.subitem);
    }
    
    // Check for direct text content (xml2js puts text in '_' property)
    if (textElement._) {
      text += textElement._ + ' ';
    }
    
    // If no specific elements found, recursively extract from all child elements
    if (!text) {
      for (const [key, value] of Object.entries(textElement)) {
        // Skip xml2js attributes (starting with $)
        if (key.startsWith('$')) continue;
        
        if (typeof value === 'string') {
          text += value + ' ';
        } else if (Array.isArray(value) || typeof value === 'object') {
          text += extractTextContent(value) + ' ';
        }
      }
    }
    
    return text.trim();
  }
  
  return '';
}

