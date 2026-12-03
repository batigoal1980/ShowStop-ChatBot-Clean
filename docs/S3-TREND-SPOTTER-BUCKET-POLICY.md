# S3 bucket policy for Trend Spotter videos (Instagram + TikTok)

Videos are uploaded to bucket **`showstop-trend-ig`** (or the value of `S3_BUCKET_NAME`) under:

**Note:** The app proxies S3 video URLs via `/api/proxy-media` so videos play in Chrome without requiring CORS on the bucket. Public read (below) is still required so the server can fetch the object.

- `trend-spotter/instagram/*` – Instagram videos  
- `trend-spotter/tiktok/*` – TikTok videos  
- `trend-spotter/covers/*` – Thumbnail (cover) images for videos (stored for future reference; optional for public read if you serve them from S3)

For the app and `<video>` tags to load these URLs, the bucket must allow **public read** for the video prefixes (and optionally `trend-spotter/covers/*` for thumbnails).

## Fix "Access Denied" for TikTok (or Instagram)

If you see **Access Denied** when opening a URL like:

`https://showstop-trend-ig.s3.us-east-2.amazonaws.com/trend-spotter/tiktok/1770619363329_xxx.mp4`

the bucket policy is likely only allowing one prefix. Update the policy so **both** prefixes are allowed.

### 1. Open the bucket policy in AWS

1. AWS Console → **S3** → bucket **showstop-trend-ig**
2. **Permissions** → **Bucket policy** → **Edit**

### 2. Ensure public read for both prefixes

The policy should allow `s3:GetObject` for both `trend-spotter/instagram/*` and `trend-spotter/tiktok/*`. For example:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PublicReadTrendSpotter",
      "Effect": "Allow",
      "Principal": "*",
      "Action": "s3:GetObject",
      "Resource": [
        "arn:aws:s3:::showstop-trend-ig/trend-spotter/instagram/*",
        "arn:aws:s3:::showstop-trend-ig/trend-spotter/tiktok/*",
        "arn:aws:s3:::showstop-trend-ig/trend-spotter/covers/*"
      ]
    }
  ]
}
```

If you already have a statement that only lists `trend-spotter/instagram/*`, add the second `Resource` line for `trend-spotter/tiktok/*`, or add a second statement for the TikTok prefix.

### 3. Block public access

Leave **Block public access** so that only the above policy applies (no “Block all public access” that would override the policy). If the bucket currently blocks all public access, you must uncheck “Block all public access” and confirm, so that the bucket policy can grant public read for these two prefixes.

After saving the policy, TikTok (and Instagram) trend-spotter URLs should load without Access Denied.
