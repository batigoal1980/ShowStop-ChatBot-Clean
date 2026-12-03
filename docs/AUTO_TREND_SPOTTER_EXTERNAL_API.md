# Auto Trend Spotter – External API

Two HTTP endpoints for automation (cron, scripts, or external services) to:

1. **Batch add videos** – Add TikTok/Instagram URLs to the library (Apify + Gemini). Returns `jobIds`; poll each and combine `libraryVideoIds`.
2. **Create trend** – Create a trend from library video IDs + trend name (Claude). Returns one `jobId`; poll until `job.templateId` is set.
3. **Combo: videos-and-trend** – Batch add URLs **and** create a trend from those new videos in one call. One `jobId`; when done, `job.templateId` and `job.libraryVideoIds` are set.

All return a `jobId` (or `jobIds`) immediately; poll the job status endpoint until the work is done.

---

## Quick start

**1. Set up auth (choose one)**

- **Option A – API key (recommended for scripts/cron):** In your server `.env` set `AUTO_TREND_SPOTTER_API_KEY=your_secret_key`. On every request send header: `x-api-key: your_secret_key`. You can optionally set `AUTO_TREND_SPOTTER_DEFAULT_USER_ID=user@example.com` so you don't need to send `userId` in the body.
- **Option B – App session:** Call the API from a logged-in browser (same origin) or send your session cookie / Bearer token. Always send `userId` in the body (the library/trend owner's email or user id).

**2. Add videos (batch supported)**

- `POST /api/trend-spotter/external/videos` with body `{ "urls": ["https://tiktok.com/...", "https://instagram.com/..."], "userId": "user@example.com" }`. You can send **many URLs** in one request (batch add).
- Response: `jobId` (first job, backward compatible), **`jobIds`** (array of all jobs), `videoCount`, **`batchCount`** (number of jobs). Large batches are split into multiple jobs (default 10 URLs per job).
- Poll **each** `GET /api/trend-spotter/jobs/:jobId` for each id in `jobIds` until all are `completed` or `failed`. Combine `job.libraryVideoIds` from every completed job to get all new library video IDs.
- Use at least 3 of those IDs for the create-trend API. Alternatively list library with `GET /api/trend-spotter/library?userId=user@example.com` (paginated; newest first).

**3. Create a trend**

- Pick at least 3 library video IDs for that user. Then `POST /api/trend-spotter/external/trends` with body `{ "videoIds": [1, 2, 3], "trendName": "My trend name", "userId": "user@example.com" }`.
- Poll `GET /api/trend-spotter/jobs/:jobId` until `job.status === 'completed'`. Then `job.templateId` is the new trend ID.

---

## How to use the batch API

1. **Call** `POST /api/trend-spotter/external/videos` with `{ "urls": ["url1", "url2", ...], "userId": "user@example.com" }`. You can send many URLs (max 100 per request; they are split into jobs of 10 by default).
2. **Response** includes `jobIds` (array). If you sent ≤10 URLs, `jobIds` has one id; if you sent 25, it has three ids.
3. **Poll** `GET /api/trend-spotter/jobs/:jobId` for **each** id in `jobIds` until each has `status: "completed"` or `"failed"`.
4. **Combine** `job.libraryVideoIds` from every completed job. You need at least 3 IDs to create a trend.
5. **Create trend:** `POST /api/trend-spotter/external/trends` with `{ "videoIds": [id1, id2, id3, ...], "trendName": "...", "userId": "..." }`. Poll that job until `job.templateId` is set.

---

## Combo API: batch add + create trend in one call

**Endpoint:** `POST /api/trend-spotter/external/videos-and-trend`

Send URLs and a trend name; the server adds all videos to the library (in batches) then creates a trend from those new videos. **One job to poll.**

**Body:** `{ "urls": ["url1", "url2", "url3", ...], "trendName": "My trend", "userId": "user@example.com" }`  
- **urls:** at least 3 TikTok or Instagram URLs (same batching and max as batch add).  
- **trendName:** required.  
- **userId:** required unless x-api-key + default user.

**Response:** `{ success, jobId, videoCount, trendName, estimatedTimeSeconds, message }`

**Poll** `GET /api/trend-spotter/jobs/:jobId`. When `job.status === "completed"`: `job.templateId` = new trend ID, `job.libraryVideoIds` = IDs of the added videos. On failure, `job.error` has the message.

---

## Generate an API key

Use a long random secret so it can't be guessed. Any of these will work:

**OpenSSL (32 bytes = 64 hex chars)**

```bash
openssl rand -hex 32
```

**Node (one-liner)**

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Example output: `a1b2c3d4e5f6...` (64 characters). Put it in `.env` as `AUTO_TREND_SPOTTER_API_KEY=...` and use the **same value** in the `x-api-key` header. Do not commit the key to git.

---

## Test script

Run `scripts/test-auto-trend-spotter-api.js` to call the APIs and poll job status. Requires Node and a running server.

**Quick check (job endpoint only):**

```bash
BASE_URL=http://localhost:5001 AUTO_TREND_SPOTTER_API_KEY=your_key USER_ID=user@example.com node scripts/test-auto-trend-spotter-api.js
```

**Test add-videos** (set `TEST_VIDEO_URL` to a real TikTok or Instagram URL; takes ~90s+ per video):

```bash
TEST_VIDEO_URL="https://www.tiktok.com/@user/video/123" BASE_URL=http://localhost:5001 AUTO_TREND_SPOTTER_API_KEY=your_key USER_ID=user@example.com node scripts/test-auto-trend-spotter-api.js --add-videos
```

**Test create-trend** (set `TEST_VIDEO_IDS=101,102,103` to at least 3 library video IDs for that user):

```bash
TEST_VIDEO_IDS=101,102,103 BASE_URL=http://localhost:5001 AUTO_TREND_SPOTTER_API_KEY=your_key USER_ID=user@example.com node scripts/test-auto-trend-spotter-api.js --create-trend
```

**Test combo (videos + trend in one job)** – need at least 3 URLs in `TEST_VIDEO_URLS` (comma-separated), optional `TREND_NAME`:

```bash
TEST_VIDEO_URLS="https://tiktok.com/...,https://tiktok.com/...,https://instagram.com/..." TREND_NAME="My trend" BASE_URL=http://localhost:5001 AUTO_TREND_SPOTTER_API_KEY=your_key USER_ID=user@example.com node scripts/test-auto-trend-spotter-api.js --videos-and-trend
```

See the script header in `scripts/test-auto-trend-spotter-api.js` for full usage.

---

## cURL examples

Replace `https://your-app.com` with your server (e.g. `http://localhost:5001`).

**Add videos (with API key) – single or batch**

```bash
# Single URL
curl -X POST "https://your-app.com/api/trend-spotter/external/videos" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_AUTO_TREND_SPOTTER_API_KEY" \
  -d '{"urls": ["https://www.tiktok.com/@user/video/123"], "userId": "user@example.com"}'

# Batch: multiple URLs (response includes jobIds array when split into multiple jobs)
curl -X POST "https://your-app.com/api/trend-spotter/external/videos" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_AUTO_TREND_SPOTTER_API_KEY" \
  -d '{"urls": ["https://tiktok.com/...", "https://instagram.com/...", "..."], "userId": "user@example.com"}'
```

**Poll job status**

```bash
curl "https://your-app.com/api/trend-spotter/jobs/JOB_ID_FROM_RESPONSE"
```

**Create trend (with API key)**

```bash
curl -X POST "https://your-app.com/api/trend-spotter/external/trends" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_AUTO_TREND_SPOTTER_API_KEY" \
  -d '{"videoIds": [101, 102, 103], "trendName": "My new trend", "userId": "user@example.com"}'
```

**Combo: batch add + create trend (one job)**

```bash
curl -X POST "https://your-app.com/api/trend-spotter/external/videos-and-trend" \
  -H "Content-Type: application/json" \
  -H "x-api-key: YOUR_AUTO_TREND_SPOTTER_API_KEY" \
  -d '{"urls": ["https://tiktok.com/...", "https://tiktok.com/...", "https://instagram.com/..."], "trendName": "My trend", "userId": "user@example.com"}'
```

---

## Authentication

- **With session**: Use your app’s normal auth (cookie or Bearer). Send `userId` in the body (email or user id).
- **Without session (server-to-server)**:
  1. Set `AUTO_TREND_SPOTTER_API_KEY` in the server environment.
  2. Send header: `x-api-key: <same value>`.
  3. Send `userId` in the body, or omit it to use `AUTO_TREND_SPOTTER_DEFAULT_USER_ID` (optional env).

---

## 1. Add videos to library (swap file) – batch add

**POST** `/api/trend-spotter/external/videos`

Adds TikTok or Instagram videos to `t_trend_spotter_library` with Apify metadata + Gemini analysis (same pipeline as the UI). **Batch add:** send many URLs in one request; they are split into multiple jobs (default 10 URLs per job, max 100 URLs per request). Poll each job in `jobIds` and combine `libraryVideoIds` when all are done.

**Request body**

```json
{
  "urls": [
    "https://www.tiktok.com/@user/video/123",
    "https://www.instagram.com/reel/abc"
  ],
  "userId": "user@example.com"
}
```

- `urls` (required): array of TikTok or Instagram video URLs. **Batch:** send up to 100 URLs per request (configurable via `AUTO_TREND_SPOTTER_MAX_URLS_PER_REQUEST`). They are processed in chunks (default 10 per job via `AUTO_TREND_SPOTTER_BATCH_SIZE`).
- `userId` (required unless using x-api-key and default user): owner of the library row (email or user id).

**Response** (200)

- **Single job (e.g. ≤10 URLs):** `{ success, jobId, jobIds: [jobId], videoCount, batchCount: 1, estimatedTimeSeconds, message }`
- **Multiple jobs (batch):** `{ success, jobId, jobIds: ["job_1", "job_2", ...], videoCount, batchCount, estimatedTimeSeconds, message }`  
  Poll each id in `jobIds`; when all are `completed`, combine each job's `libraryVideoIds` to get the full list of new video IDs.

Example (single or first job):

```json
{
  "success": true,
  "jobId": "job_1734567890123_abc123",
  "jobIds": ["job_1734567890123_abc123"],
  "videoCount": 2,
  "batchCount": 1,
  "estimatedTimeSeconds": 180,
  "message": "Videos are being added to the library. Poll GET /api/trend-spotter/jobs/:jobId for status."
}
```

Example (batch, 25 URLs → 3 jobs):

```json
{
  "success": true,
  "jobId": "job_1734567890123_aaa",
  "jobIds": ["job_1734567890123_aaa", "job_1734567890123_bbb", "job_1734567890123_ccc"],
  "videoCount": 25,
  "batchCount": 3,
  "estimatedTimeSeconds": 2250,
  "message": "Batch add: 25 videos in 3 jobs. Poll each GET /api/trend-spotter/jobs/:jobId; combine job.libraryVideoIds from all when done."
}
```

**Poll job status**

**GET** `/api/trend-spotter/jobs/:jobId`

Example response when completed:

```json
{
  "success": true,
  "job": {
    "id": "job_...",
    "status": "completed",
    "userId": "user@example.com",
    "type": "library_add",
    "libraryCount": 2,
    "failedCount": 0,
    "libraryVideoIds": [101, 102],
    "completedAt": "..."
  }
}
```

Use `job.libraryVideoIds` as the video IDs for the create-trend API (you need at least 3). If the job was created by the external add-videos API, this array is always present on completion (may be empty if all inserts failed).

`status` is one of: `running` | `completed` | `failed`. On `failed`, `job.error` contains the message.

---

## 2. Create trend from video set

**POST** `/api/trend-spotter/external/trends`

Creates a trend from existing library videos (same flow as “Submit trend” in the UI: Claude trend extraction, then save template and link videos).

**Request body**

```json
{
  "videoIds": [101, 102, 103, 104],
  "trendName": "My new trend name",
  "userId": "user@example.com"
}
```

- `videoIds` (required): array of at least 3 library video IDs (from `t_trend_spotter_library.id`).
- `trendName` (required): name for the new trend.
- `userId` (required unless using x-api-key and default user): owner of the library videos and the new trend.

**Response** (200)

```json
{
  "success": true,
  "jobId": "job_1734567890456_def456",
  "videoCount": 4,
  "trendName": "My new trend name",
  "estimatedTimeSeconds": 20,
  "message": "Trend creation started. Poll GET /api/trend-spotter/jobs/:jobId for status."
}
```

**Poll job status**

**GET** `/api/trend-spotter/jobs/:jobId`

When completed, `job.templateId` is the new trend ID and `job.status === 'completed'`.

---

## Errors

- **400**: Invalid body (e.g. missing `urls`/`videoIds`/`trendName`, &lt; 3 videos for trends, invalid URLs).
- **401**: Missing auth (no session and no valid `x-api-key`, or missing `userId` when required).
- **403**: e.g. video limit exceeded (add-videos).
- **500**: Server error; check `error` in the JSON body and server logs.

---

## Env summary

| Variable | Purpose |
|----------|--------|
| `AUTO_TREND_SPOTTER_API_KEY` | Secret for `x-api-key` header (enables server-to-server calls). |
| `AUTO_TREND_SPOTTER_DEFAULT_USER_ID` | Default `userId` when using api key and not sending `userId` in body. |
| `AUTO_TREND_SPOTTER_BATCH_SIZE` | Max URLs per job when batch adding (default 10). |
| `AUTO_TREND_SPOTTER_MAX_URLS_PER_REQUEST` | Max URLs allowed in one add-videos request (default 100). |

Apify and Gemini are already required for the main Trend Spotter flow; the same keys are used for these endpoints.
