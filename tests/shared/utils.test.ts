// Unit tests for shared utility functions

import { 
  getBillKey, 
  parseBillKey, 
  mapBillTypeToDisplayName, 
  determineChamber, 
  cleanText, 
  chunkText, 
  validateBillData 
} from '../../src/shared/utils';

describe('Utils', () => {
  describe('getBillKey', () => {
    test('creates correct bill key for House bill', () => {
      const result = getBillKey(119, 'hr', 1);
      expect(result).toBe('hr1-119');
    });

    test('creates correct bill key for Senate bill', () => {
      const result = getBillKey(119, 's', 2456);
      expect(result).toBe('s2456-119');
    });

    test('creates correct bill key for House resolution', () => {
      const result = getBillKey(118, 'hres', 123);
      expect(result).toBe('hres123-118');
    });
  });

  describe('parseBillKey', () => {
    test('parses House bill key correctly', () => {
      const result = parseBillKey('hr1-119');
      expect(result).toEqual({
        congress: 119,
        billType: 'hr',
        billNumber: 1
      });
    });

    test('parses Senate resolution key correctly', () => {
      const result = parseBillKey('sres456-118');
      expect(result).toEqual({
        congress: 118,
        billType: 'sres',
        billNumber: 456
      });
    });
  });

  describe('mapBillTypeToDisplayName', () => {
    test('maps House bill types correctly', () => {
      expect(mapBillTypeToDisplayName('hr')).toBe('H.R.');
      expect(mapBillTypeToDisplayName('hres')).toBe('H.Res.');
      expect(mapBillTypeToDisplayName('hjres')).toBe('H.J.Res.');
      expect(mapBillTypeToDisplayName('hconres')).toBe('H.Con.Res.');
    });

    test('maps Senate bill types correctly', () => {
      expect(mapBillTypeToDisplayName('s')).toBe('S.');
      expect(mapBillTypeToDisplayName('sres')).toBe('S.Res.');
      expect(mapBillTypeToDisplayName('sjres')).toBe('S.J.Res.');
      expect(mapBillTypeToDisplayName('sconres')).toBe('S.Con.Res.');
    });

    test('handles case insensitive input', () => {
      expect(mapBillTypeToDisplayName('HR')).toBe('H.R.');
      expect(mapBillTypeToDisplayName('S')).toBe('S.');
    });

    test('returns uppercase for unknown types', () => {
      expect(mapBillTypeToDisplayName('unknown')).toBe('UNKNOWN');
    });
  });

  describe('determineChamber', () => {
    test('identifies House bills correctly', () => {
      expect(determineChamber('hr')).toBe('House');
      expect(determineChamber('hres')).toBe('House');
      expect(determineChamber('hjres')).toBe('House');
      expect(determineChamber('hconres')).toBe('House');
    });

    test('identifies Senate bills correctly', () => {
      expect(determineChamber('s')).toBe('Senate');
      expect(determineChamber('sres')).toBe('Senate');
      expect(determineChamber('sjres')).toBe('Senate');
      expect(determineChamber('sconres')).toBe('Senate');
    });

    test('handles case insensitive input', () => {
      expect(determineChamber('HR')).toBe('House');
      expect(determineChamber('S')).toBe('Senate');
    });
  });

  describe('cleanText', () => {
    test('removes extra whitespace', () => {
      const result = cleanText('This   has    multiple   spaces');
      expect(result).toBe('This has multiple spaces');
    });

    test('removes special characters but keeps punctuation', () => {
      const result = cleanText('Text with @#$ special chars, but keep punctuation!');
      expect(result).toBe('Text with  special chars, but keep punctuation!');
    });

    test('trims leading and trailing whitespace', () => {
      const result = cleanText('  trimmed text  ');
      expect(result).toBe('trimmed text');
    });

    test('handles empty string', () => {
      const result = cleanText('');
      expect(result).toBe('');
    });
  });

  describe('chunkText', () => {
    test('returns single chunk for short text', () => {
      const text = 'This is a short text.';
      const result = chunkText(text, 100);
      expect(result).toEqual([text]);
    });

    test('splits text into chunks at sentence boundaries', () => {
      const text = 'First sentence. Second sentence. Third sentence.';
      const result = chunkText(text, 30);
      expect(result.length).toBeGreaterThan(1);
      expect(result.join(' ')).toContain('First sentence.');
      expect(result.join(' ')).toContain('Third sentence.');
    });

    test('handles text without punctuation', () => {
      const text = 'Word '.repeat(1000); // Long text without sentences
      const result = chunkText(text.trim(), 100);
      expect(result.length).toBeGreaterThan(1);
      expect(result.every(chunk => chunk.length <= 100)).toBe(true);
    });

    test('respects maxChunkSize parameter', () => {
      const text = 'Word '.repeat(100);
      const result = chunkText(text.trim(), 50);
      expect(result.every(chunk => chunk.length <= 50)).toBe(true);
    });

    test('filters out empty chunks', () => {
      const text = '... ... ...';
      const result = chunkText(text, 100);
      expect(result.every(chunk => chunk.length > 0)).toBe(true);
    });
  });

  describe('validateBillData', () => {
    test('returns true for valid bill data', () => {
      const validData = {
        congress: 119,
        billType: 'hr',
        billNumber: 1,
        title: 'Test Bill',
        fullText: 'This is the bill text.'
      };
      expect(validateBillData(validData)).toBe(true);
    });

    test('returns false for missing required fields', () => {
      const invalidData = {
        congress: 119,
        billType: 'hr'
        // Missing billNumber, title, fullText
      };
      expect(validateBillData(invalidData)).toBe(false);
    });

    test('returns false for null data', () => {
      expect(validateBillData(null)).toBe(false);
    });

    test('returns false for undefined data', () => {
      expect(validateBillData(undefined)).toBe(false);
    });

    test('returns false for empty object', () => {
      expect(validateBillData({})).toBe(false);
    });
  });
});