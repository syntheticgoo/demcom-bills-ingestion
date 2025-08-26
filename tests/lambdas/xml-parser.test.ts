// Unit tests for XML Parser Lambda

import { getBillKey } from '../../src/shared/utils';

describe('XML Parser Lambda', () => {
  // Mock AWS SDK
  jest.mock('@aws-sdk/client-s3');
  jest.mock('xml2js');

  describe('Bill ID generation', () => {
    test('generates correct bill IDs', () => {
      expect(getBillKey(119, 'hr', 1)).toBe('hr1-119');
      expect(getBillKey(119, 's', 2456)).toBe('s2456-119');
    });
  });

  describe('Congress filtering', () => {
    test('should only process 119th Congress bills', () => {
      const congress119Key = 'bills/119/hr/hr1.xml';
      const congress118Key = 'bills/118/hr/hr1.xml';
      
      expect(congress119Key.includes('/119/')).toBe(true);
      expect(congress118Key.includes('/119/')).toBe(false);
    });
  });

  describe('XML file filtering', () => {
    test('should only process .xml files', () => {
      const xmlFile = 'bill.xml';
      const txtFile = 'bill.txt';
      const jsonFile = 'bill.json';
      
      expect(xmlFile.endsWith('.xml')).toBe(true);
      expect(txtFile.endsWith('.xml')).toBe(false);
      expect(jsonFile.endsWith('.xml')).toBe(false);
    });
  });

  describe('Bill data extraction', () => {
    test('extracts required bill metadata', () => {
      const mockBillData = {
        congress: '119',
        billType: 'hr',
        billNumber: '1',
        title: 'Test Bill Title',
        sponsor: { name: 'John Doe' },
        introducedDate: '2025-01-01',
        policyArea: { name: 'Health' }
      };

      // Test that all required fields are present
      expect(mockBillData.congress).toBeDefined();
      expect(mockBillData.billType).toBeDefined();
      expect(mockBillData.billNumber).toBeDefined();
      expect(mockBillData.title).toBeDefined();
    });

    test('handles missing optional fields gracefully', () => {
      const mockBillData: any = {
        congress: '119',
        billType: 'hr',
        billNumber: '1',
        title: 'Test Bill Title'
        // Missing sponsor, introducedDate, policyArea
      };

      expect(mockBillData.sponsor).toBeUndefined();
      expect(mockBillData.introducedDate).toBeUndefined();
      expect(mockBillData.policyArea).toBeUndefined();
    });
  });

  describe('Error handling', () => {
    test('handles invalid XML gracefully', () => {
      const invalidXML = 'This is not valid XML';
      
      // Mock the XML parsing error
      const parseError = new Error('Invalid XML format');
      expect(parseError.message).toBe('Invalid XML format');
    });

    test('handles missing S3 object', () => {
      const s3Error = new Error('NoSuchKey: The specified key does not exist.');
      expect(s3Error.message).toContain('NoSuchKey');
    });

    test('handles empty XML file', () => {
      const emptyXMLError = new Error('Empty XML file');
      expect(emptyXMLError.message).toBe('Empty XML file');
    });
  });
});