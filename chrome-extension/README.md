# Trend Spotter Chrome Extension

A Chrome extension to extract bookmarked TikTok and Instagram video URLs and send them to the Trend Spotter API for analysis.

## Features

- 🔍 Extract all bookmarked/saved TikTok video URLs from your account
- 📸 Extract all saved Instagram posts/reels from your account
- 📋 Copy URLs to clipboard
- 🚀 Send URLs directly to Trend Spotter API
- 💾 Save API endpoint configuration
- 🎯 Simple, intuitive UI

## Installation

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked"
4. Select the `chrome-extension` folder
5. The extension icon should appear in your toolbar

## Usage

### TikTok:
1. **Navigate to TikTok**: Go to `tiktok.com` and log in
2. **Open Saved Videos**: 
   - Go to your profile (click your profile picture)
   - Click on "Saved" or "Favorites" tab
   - This shows videos you saved from other creators (not your own posts)
   - **Note:** Extension automatically scrolls to load all saved videos. No manual scrolling needed!
3. **Click Extension Icon**: Click the Trend Spotter extension icon in your toolbar
4. **Extract URLs**: Click "Extract Saved URLs" button
5. **Review URLs**: Check the extracted URLs
6. **Configure API** (optional): Enter your Trend Spotter API endpoint, or leave empty for production default
7. **Send to Trend Spotter**: Click "Send to Trend Spotter" to process the videos

### Instagram:
1. **Navigate to Instagram**: Go to `instagram.com` and log in
2. **Open Saved Posts**: 
   - Go to `instagram.com/YOUR_USERNAME/saved/all-posts/` (e.g., `instagram.com/robert.dong/saved/all-posts/`)
   - Or: Open your profile → Click "Saved" → Select "All Posts"
   - This shows posts/reels you saved from other creators (not your own posts)
   - **Note:** Extension automatically scrolls to load all saved posts. No manual scrolling needed!
3. **Click Extension Icon**: Click the Trend Spotter extension icon in your toolbar
4. **Extract URLs**: Click "Extract Saved URLs" button
5. **Review URLs**: Check the extracted URLs
6. **Configure API** (optional): Enter your Trend Spotter API endpoint, or leave empty for production default
7. **Send to Trend Spotter**: Click "Send to Trend Spotter" to process the posts/reels

## API Configuration

By default, the extension uses `http://localhost:3000/api/trend-spotter/process`.

To use a different endpoint:
1. Enter your API URL in the "API Endpoint" field
2. The URL will be saved automatically for future use

Example API URLs:
- Local: `http://localhost:3000/api/trend-spotter/process`
- Production: `https://your-domain.com/api/trend-spotter/process`

## Icons

The extension requires icon files. You can:
1. Create simple icons using any image editor
2. Use online icon generators
3. Use placeholder images (16x16, 48x48, 128x128 pixels)

Place icon files in the `icons/` folder:
- `icon16.png` (16x16 pixels)
- `icon48.png` (48x48 pixels)
- `icon128.png` (128x128 pixels)

## Development

### File Structure
```
chrome-extension/
├── manifest.json       # Extension manifest
├── popup.html          # Extension popup UI
├── popup.js            # Popup logic
├── content.js          # Content script (runs on TikTok pages)
├── styles.css          # Styling
├── icons/              # Extension icons
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md           # This file
```

### Testing

1. Load the extension in Chrome (see Installation)
2. Open TikTok and navigate to saved videos
3. Click the extension icon
4. Test URL extraction
5. Test API communication

## Troubleshooting

**No URLs extracted (TikTok):**
- Make sure you're on the TikTok Saved/Favorites page (not your own profile showing your posts)
- The extension automatically filters out your own videos - it only extracts videos from other creators that you saved
- Scroll down to load more videos
- Try refreshing the page and extracting again

**No URLs extracted (Instagram):**
- Make sure you're on `instagram.com/YOUR_USERNAME/saved/all-posts/` (not just `/saved/`)
- Scroll down to load posts (Instagram uses lazy loading)
- The extension automatically filters out your own posts - it only extracts posts/reels from other creators that you saved
- Try refreshing the page and extracting again

**API connection failed:**
- Check that your API endpoint is correct
- Ensure CORS is enabled on your API server
- Check browser console for detailed error messages

**Extension not working:**
- Reload the extension in `chrome://extensions/`
- Check that you're on `tiktok.com` or `instagram.com` domain
- Verify extension permissions are granted

## Permissions

The extension requires:
- `activeTab`: To access the current TikTok or Instagram tab
- `storage`: To save extracted URLs and API configuration
- `host_permissions`: To access TikTok and Instagram pages

## License

Part of the ShowStop ChatBot project.

