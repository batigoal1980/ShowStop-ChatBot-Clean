# Apify Metadata Structure

## Overview
The video library now uses **Apify metadata as the PRIMARY source** of truth. The full raw Apify response is stored in the `apify_metadata` JSONB column, and commonly used fields are extracted to individual columns for easy querying.

## Database Structure

### Primary Source: `apify_metadata` (JSONB)
This column stores the **complete, unmodified Apify response** for each video. All fields from Apify are preserved here.

### Extracted Columns (for easy access)
These columns are extracted from `apify_metadata` but the JSONB is the source of truth:
- `apify_hashtags` (TEXT[]) - Extracted hashtags
- `apify_caption` (TEXT) - Video caption/text
- `apify_author_username` (TEXT) - Creator username
- `apify_likes` (INTEGER) - Like count
- `apify_comments` (INTEGER) - Comment count
- `apify_shares` (INTEGER) - Share count
- `apify_views` (INTEGER) - View count
- `apify_posted_date` (TIMESTAMP) - Posted date

## Apify Response Fields (TikTok Example)

Based on the user's example, Apify returns fields like:
```json
{
  "authorMeta.avatar": "https://...",
  "authorMeta.name": "tom.cashman",
  "text": "Breaking up via Wordle #wordle #fyp #foryou #foryoupage #fy #breakups",
  "diggCount": 465100,
  "shareCount": 8397,
  "playCount": 3500000,
  "commentCount": 1072,
  "videoMeta.duration": 26,
  "musicMeta.musicName": "original sound",
  "musicMeta.musicAuthor": "cashman.tom",
  "musicMeta.musicOriginal": true,
  "createTimeISO": "2022-01-27T03:45:41.000Z",
  "webVideoUrl": "https://www.tiktok.com/@tom.cashman/video/7057727079848103169"
}
```

## Field Extraction Logic

### Hashtags
1. First checks `hashtags` array in Apify response
2. If not found, extracts from `text` field using regex: `/#[\w\u{1F300}-\u{1F9FF}]+/gu`
3. Removes duplicates

### Posted Date
1. **Priority 1**: `createTimeISO` (ISO format string)
2. **Priority 2**: `createTime` (Unix timestamp in seconds)
3. **Priority 3**: `timestamp` (Unix timestamp)
4. **Priority 4**: `takenAt` (Instagram)

### Creator Username
1. `authorMeta.uniqueId` (TikTok)
2. `authorMeta.name`
3. `author.username`
4. `username`
5. Extract from URL: `@username` pattern

### Engagement Metrics
- **Views**: `playCount` → `viewCount` → `views`
- **Likes**: `diggCount` → `likeCount` → `likes`
- **Comments**: `commentCount` → `comments`
- **Shares**: `shareCount` → `shares`

## Frontend Usage

The frontend now reads from `apify_metadata` JSONB first, then falls back to individual columns:

```javascript
// Example: Getting views
const getApifyValue = (video, field) => {
  if (video.apify_metadata) {
    const meta = typeof video.apify_metadata === 'string' 
      ? JSON.parse(video.apify_metadata) 
      : video.apify_metadata;
    
    // Read from JSONB first
    return meta.playCount || meta.viewCount || meta.views;
  }
  
  // Fallback to column
  return video.apify_views || 0;
};
```

## Cleaning the Library

To clean the existing library and start fresh with Apify metadata:

```bash
node scripts/clean-video-library.js
```

This will:
1. Delete all existing videos from `t_trend_spotter_library`
2. Allow you to re-add videos, which will now store the full Apify response

## Benefits

1. **Complete Data**: All Apify fields are preserved, not just commonly used ones
2. **Future-Proof**: New Apify fields are automatically available
3. **Flexibility**: Can query any Apify field using JSONB operators
4. **Backward Compatible**: Individual columns still work for existing queries

