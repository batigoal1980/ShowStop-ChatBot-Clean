# Chrome Web Store Submission Guide

## Prerequisites

1. **Chrome Web Store Developer Account**
   - Go to https://chrome.google.com/webstore/devconsole
   - Sign in with your Google account
   - Pay the one-time $5 registration fee (if not already done)

2. **Prepare Extension Package**
   - Generate icons (see `create-icons.html`)
   - Ensure all files are ready

## Step 1: Generate Icons

1. Open `create-icons.html` in your browser
2. Click "Download All Icons"
3. Save the three PNG files to `chrome-extension/icons/`:
   - `icon16.png` (16x16 pixels)
   - `icon48.png` (48x48 pixels)
   - `icon128.png` (128x128 pixels)

## Step 2: Prepare Screenshots

1. **Take screenshots** of the extension in action:
   - Extension popup with extracted URLs (TikTok)
   - Extension popup with extracted URLs (Instagram)
   - URL list with remove buttons
   - Sending to Trend Spotter
   - Trend Spotter page with running jobs
   - Generated trend template

2. **Resize screenshots** to maximum 1280x800 pixels:
   ```bash
   # Using ImageMagick (if installed)
   convert screenshot.png -resize 1280x800> screenshot_resized.png
   
   # Or use online tools:
   # - https://www.iloveimg.com/resize-image
   # - https://imageresizer.com/
   # - macOS Preview: Tools → Adjust Size
   # - Windows Photos: Resize option
   ```

## Step 3: Create Extension Package

1. **Remove development files** (optional but recommended):
   ```bash
   cd chrome-extension
   rm -f create-icons.html .gitignore
   ```

2. **Create ZIP file**:
   ```bash
   # On macOS/Linux
   zip -r trend-spotter-extension.zip . -x "*.git*" "*.DS_Store" "create-icons.html"
   
   # Or manually:
   # - Select all files in chrome-extension folder
   # - Right-click → Compress (macOS) or Send to → Compressed folder (Windows)
   ```

## Step 4: Prepare Permission Justifications

Before submitting, prepare your permission justifications. See `PERMISSION_JUSTIFICATIONS.md` for ready-to-use justifications for:
- activeTab
- storage
- scripting
- Host permissions (TikTok and Instagram domains)

**Quick tips:**
- Be specific about why each permission is needed
- Explain that access only happens when user explicitly clicks
- Emphasize that no automatic data collection occurs
- Keep justifications under 1000 characters each

## Step 5: Prepare Store Listing

### Required Information:

**Name:** Trend Spotter - TikTok & Instagram Bookmark Extractor

**Short Description (132 chars max):**
Extract bookmarked TikTok & Instagram video URLs and send them to Trend Spotter for AI-powered trend analysis.

**Detailed Description:**
```
Trend Spotter Extension helps you extract bookmarked TikTok and Instagram videos and analyze them for trending patterns.

Features:
• Extract saved/favorited TikTok video URLs from your account
• Extract saved Instagram posts/reels from your account
• Filter out your own videos/posts automatically
• Remove individual URLs before sending
• Send directly to Trend Spotter API for analysis
• Generate trend templates from common video elements

How to Use TikTok:
1. Navigate to your TikTok Saved/Favorites page
2. Click the extension icon
3. Extract bookmarked video URLs
4. Review and remove unwanted URLs
5. Send to Trend Spotter for AI analysis

How to Use Instagram:
1. Navigate to instagram.com/YOUR_USERNAME/saved/all-posts/ (e.g., instagram.com/robert.dong/saved/all-posts/)
   Or: Open your profile → Click "Saved" → Select "All Posts"
2. Scroll down to load posts (Instagram uses lazy loading)
3. Click the extension icon
4. Extract saved post/reel URLs
5. Review and remove unwanted URLs
6. Send to Trend Spotter for AI analysis

Note: Extracts first 20 videos/posts per extraction. Scroll down and extract again for more content.

Perfect for content creators, marketers, and trend analysts who want to discover patterns in viral TikTok and Instagram content.
```

**Category:** Productivity

**Language:** English

**Privacy Policy URL:** (Required - create a privacy policy page on your website)

**Screenshots:** (Take 1-5 screenshots of the extension in action)
- **Size:** Maximum 1280x800 pixels
- **Format:** PNG or JPEG
- **Recommended screenshots:**
  - Screenshot 1: Extension popup showing URL extraction
  - Screenshot 2: List of extracted URLs with remove buttons
  - Screenshot 3: Sending to Trend Spotter
  - Screenshot 4: Trend Spotter page showing running jobs
  - Screenshot 5: Generated trend template view

**Promotional Images (optional but recommended):**
- **Small tile:** 440x280 pixels
- **Large tile:** 920x680 pixels (max 1280x800)
- **Marquee:** 1400x560 pixels (max 1280x800)

**Note:** All images must be maximum 1280x800 pixels. Resize larger images before uploading.

## Step 6: Privacy Policy

Create a privacy policy that states:
- The extension only accesses TikTok and Instagram pages when you click the extension icon
- URLs are stored locally in Chrome storage
- No data is sent to third parties except your configured API endpoint
- No personal information is collected

Example privacy policy template:
```
Privacy Policy for Trend Spotter Extension

Last updated: [Date]

Data Collection:
- This extension only accesses TikTok.com and Instagram.com when you explicitly click the extension icon
- Extracted URLs are stored locally in your browser (Chrome storage)
- No personal information is collected or transmitted

Data Usage:
- URLs are only sent to your configured API endpoint (default: localhost)
- No data is shared with third parties
- All processing happens on your configured server

Data Storage:
- URLs are stored locally in Chrome's storage API
- You can clear stored URLs at any time using the "Clear" button
- No data is stored on external servers

Contact: [Your contact email]
```

## Step 7: Submit to Chrome Web Store

1. Go to https://chrome.google.com/webstore/devconsole
2. Click "New Item"
3. Upload your ZIP file
4. Fill in all required fields:
   - Name
   - Description
   - Category
   - Language
   - Privacy Policy URL
   - Screenshots
5. Set visibility:
   - **Unlisted** (recommended for testing) - Only accessible via direct link
   - **Public** - Searchable in Chrome Web Store
6. Click "Submit for Review"

## Step 8: Review Process

- Review typically takes 1-3 business days
- You'll receive email notifications about the status
- If rejected, address the feedback and resubmit

## Common Rejection Reasons

1. **Missing Privacy Policy** - Must have a publicly accessible privacy policy
2. **Insufficient Description** - Provide detailed description of functionality
3. **Missing Permissions Justification** - Explain why each permission is needed
4. **Broken Functionality** - Test thoroughly before submission

## Permissions Explanation

In your store listing, explain why each permission is needed:

- **activeTab**: To access the current TikTok or Instagram tab and extract video/post URLs
- **storage**: To save extracted URLs and API configuration locally
- **scripting**: To inject content script for URL extraction
- **host_permissions (tiktok.com & instagram.com)**: To access TikTok and Instagram pages for extraction

## Post-Submission

1. Monitor reviews and ratings
2. Respond to user feedback
3. Update the extension as needed
4. Submit updates through the developer console

## Version Updates

When updating:
1. Increment version in `manifest.json`
2. Create new ZIP package
3. Upload in developer console
4. Submit for review (updates are usually faster)

## Support

For issues or questions:
- Check Chrome Web Store Developer Documentation
- Review Chrome Extension Policies
- Contact Chrome Web Store support if needed

