# Apify Bulk Processing Implementation

## Overview

This document describes the changes made to optimize Apify job processing by implementing bulk downloads and a global queue system.

## Problem

- **Memory Limit**: Apify has a memory limit of 32GB total across all concurrent jobs
- **Per-Job Memory**: Each Apify job uses ~4GB of memory
- **Previous Issue**: Processing 30 URLs created 30 separate jobs (120GB total), exceeding the 32GB limit
- **Result**: Jobs failed with "exceeded the memory limit" errors

## Solution

### 1. Global Queue (Max 8 Concurrent Jobs)

**File**: `scripts/apify-queue-manager.js`

- Changed `maxConcurrent` from 30 to 8
- Each job slot can process multiple URLs in bulk
- Queue is global across all users/requests
- Ensures we never exceed: 8 jobs × 4GB = 32GB (within limit)

### 2. Bulk Download Processing

**File**: `scripts/process-trend-spotter-urls.js`

#### Key Changes:

1. **`processBulkUrlsWithApifyImpl(urlOrUrls)`**
   - Accepts single URL or array of URLs
   - Groups URLs by platform (TikTok vs Instagram)
   - Processes each platform in bulk

2. **`processPlatformUrls(platform, urls)`**
   - Creates ONE Apify job for multiple URLs of the same platform
   - For TikTok: `postURLs: [url1, url2, ...]` (array)
   - For Instagram: `directUrls: [url1, url2, ...]` (array)
   - Returns array of results (one per URL)

3. **`downloadVideosWithApify(urls)`**
   - Groups URLs by platform first
   - Creates ONE bulk job per platform (instead of one per URL)
   - Example: 30 URLs (20 TikTok + 10 Instagram) = 2 jobs instead of 30

## Benefits

### Memory Efficiency
- **Before**: 30 URLs = 30 jobs = 120GB (exceeds limit)
- **After**: 30 URLs = 2 jobs (1 TikTok + 1 Instagram) = 8GB (within limit)

### Performance
- Fewer Apify API calls
- Faster processing (parallel bulk downloads)
- Better resource utilization

### Scalability
- Can handle large batches (100+ URLs) without hitting memory limits
- Global queue ensures fair resource allocation across all users

## Example Flow

### Before (30 URLs):
```
30 TikTok URLs → 30 separate Apify jobs → 30 × 4GB = 120GB ❌ (exceeds limit)
```

### After (30 URLs):
```
30 URLs (20 TikTok + 10 Instagram)
  ↓
Group by platform
  ↓
2 bulk jobs:
  - 1 TikTok job (20 URLs) = 4GB
  - 1 Instagram job (10 URLs) = 4GB
  ↓
Total: 8GB ✅ (within limit)
```

## Queue Management

The global queue ensures:
- Maximum 8 concurrent Apify jobs across ALL users
- Jobs are queued when all 8 slots are full
- Automatic processing when slots become available
- Fair distribution of resources

## Testing

To test the implementation:

1. **Small batch (1-8 URLs)**: Should process immediately
2. **Medium batch (9-30 URLs)**: Should create 1-2 bulk jobs
3. **Large batch (100+ URLs)**: Should queue jobs and process in batches

## Monitoring

Check queue status via:
- Server logs: `📊 Queue status: X active, Y queued, Z slots available`
- API endpoint: `/api/trend-spotter/queue-status` (if available)

## Notes

- Each bulk job processes URLs of the same platform only
- Mixed platform batches are split into separate jobs automatically
- Results are matched back to original URLs using URL matching logic
- Failed URLs return `null` but don't block other URLs in the batch

