# Bills Ingestion - Local Testing Guide

## Quick Testing Commands

### TypeScript Build
```bash
npm run build
```

### Run Test Suite
```bash
npm test
```

### Manual GPO API Testing
Create a temporary test file to verify GPO connectivity:

```javascript
const axios = require('axios');

async function testGPOAPI() {
  // Test bill types discovery
  const response = await axios.get('https://www.govinfo.gov/bulkdata/json/BILLS/119/1');
  const folders = response.data.files.filter(f => f.folder === true);
  console.log('Bill types found:', folders.map(f => f.name));
  
  // Test XML file listing
  const billResponse = await axios.get('https://www.govinfo.gov/bulkdata/json/BILLS/119/1/hr');
  const xmlFiles = billResponse.data.files.filter(f => !f.folder && f.name.endsWith('.xml'));
  console.log('Sample XML files:', xmlFiles.slice(0, 3).map(f => f.name));
}

testGPOAPI().catch(console.error);
```

## Key Changes Made

### 1. GPO JSON API Integration
- **Before**: HTML scraping with regex
- **After**: JSON API endpoints for reliable data access
- **URLs**: 
  - Session directory: `https://www.govinfo.gov/bulkdata/json/BILLS/119/1`
  - Bill type directories: `https://www.govinfo.gov/bulkdata/json/BILLS/119/1/{billType}`

### 2. Complete Bill Type Support
Now supports all 8 congressional bill types:
- `hr` (House Bills)
- `hres` (House Resolutions) 
- `hjres` (House Joint Resolutions)
- `hconres` (House Concurrent Resolutions)
- `s` (Senate Bills)
- `sres` (Senate Resolutions)
- `sjres` (Senate Joint Resolutions)
- `sconres` (Senate Concurrent Resolutions)

### 3. Direct XML Processing
- **Before**: ZIP file download + extraction
- **After**: Direct XML file downloads from GPO URLs
- **Benefit**: Simpler, faster processing

### 4. Enhanced XML Parsing
Updated to handle actual GPO XML structure:
- Dublin Core metadata extraction
- Legislative body text processing
- Proper bill number/type parsing from `legis-num`
- Support for all GPO legislative elements

### 5. Step Functions Integration
Added XML parsing stage to workflow:
1. **ValidateInput** → **ParseXML** → **GenerateEmbeddings** → **StoreVectors**
2. Better error handling for each stage
3. Proper data flow between stages

## Architecture Overview

```
EventBridge Schedule (Daily)
  ↓
Batch Orchestrator Lambda
  ↓ (Discovers bills via GPO JSON API)
Step Functions Workflow (per bill)
  ↓
XML Parser Lambda → Embeddings Generator → Vector Storage
  ↓
S3 Vector Index + Raw XML Backup
```

## Testing Production-like Scenarios

1. **Large Volume**: The service processes 1000+ bills per session
2. **Rate Limiting**: 500ms delays between API calls, 2s between batches
3. **Error Handling**: Retries, fallbacks, and comprehensive logging
4. **Incremental Updates**: Only processes new/updated bills

## Monitoring Points

- **Bill Discovery**: Count of bills found vs expected
- **XML Parsing**: Success rate and error types  
- **API Throttling**: Response times from GPO
- **Vector Generation**: Embedding quality and storage success