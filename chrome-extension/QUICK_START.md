# Quick Start Guide

## Step 1: Generate Icons

1. Open `create-icons.html` in your browser
2. Click "Download All Icons"
3. Save the three PNG files to the `icons/` folder:
   - `icon16.png`
   - `icon48.png`
   - `icon128.png`

## Step 2: Load Extension in Chrome

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top right)
3. Click **Load unpacked**
4. Select the `chrome-extension` folder
5. The extension icon should appear in your toolbar

## Step 3: Use the Extension

1. Go to `tiktok.com` and log in
2. Navigate to your **Saved** or **Favorites** page
3. Scroll to load all videos you want to extract
4. Click the **Trend Spotter** extension icon
5. Click **Extract Bookmarked URLs**
6. Review the extracted URLs
7. (Optional) Configure your API endpoint
8. Click **Send to Trend Spotter**

## Troubleshooting

**Icons not showing:**
- Make sure you've generated and saved the icon files in the `icons/` folder
- Reload the extension after adding icons

**No URLs extracted:**
- Make sure you're on the TikTok Saved/Favorites page
- Scroll down to load more videos before extracting
- Try refreshing the page

**API connection failed:**
- Check that your server is running
- Verify the API endpoint URL is correct
- Check browser console (F12) for error details
- Make sure CORS is enabled on your server

## API Endpoint

Default: `http://localhost:3000/api/trend-spotter/process`

The extension will remember your API URL for future use.

