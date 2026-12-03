# Railway Environment Variables Setup

## Trend Spotter Feature Requirements

The Trend Spotter feature requires the following environment variables to be set on Railway:

### Required Environment Variables

1. **`APIFY_API_TOKEN`**
   - Purpose: Used to download videos from TikTok and Instagram via Apify
   - Current value (local): `your_apify_api_token`
   - Note: The code also checks for `APIFY_TOKEN` as a fallback

2. **`GEMINI_API_KEY`**
   - Purpose: Used for AI-powered video analysis (visual, audio, text, distinct features)
   - Current value (local): Check your local `.env` file
   - Note: There's a fallback key in the code, but you should set your own

### How to Set on Railway

1. Go to your Railway project dashboard
2. Select your service
3. Go to the **Variables** tab
4. Add the following environment variables:

```
APIFY_API_TOKEN=your_apify_api_token
GEMINI_API_KEY=your_gemini_api_key_here
```

5. After adding the variables, Railway will automatically redeploy your service

### Verification

After deployment, you can verify the environment variables are set by checking the Railway logs. The Trend Spotter should work without warnings about missing API tokens.

### Additional Notes

- The `DATABASE_URL` should already be configured on Railway (it's typically auto-set)
- Make sure both variables are set before testing the Trend Spotter feature
- If you see warnings in logs about missing tokens, the environment variables may not be properly set

