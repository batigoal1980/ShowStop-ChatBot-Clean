# Chrome Web Store Permission Justifications

## Permission Justifications

### activeTab Justification (1000 chars max)

```
The extension requires "activeTab" permission to access the current TikTok or Instagram tab when the user explicitly clicks the extension icon. This permission allows the extension to:

1. Extract video/post URLs from the TikTok Saved/Favorites page or Instagram saved posts page that the user is currently viewing
2. Read the page content only when the user initiates the action by clicking the extension popup
3. Identify and filter out the user's own videos/posts from saved content

The extension does NOT access tabs automatically or without user interaction. It only activates when the user clicks the extension icon and then clicks the "Extract Saved URLs" button. This permission is essential for the extension's core functionality of extracting bookmarked TikTok video URLs and Instagram post/reel URLs from the user's saved content.
```

### storage Justification (1000 chars max)

```
The extension uses "storage" permission to save data locally in the user's browser:

1. Store extracted TikTok video URLs and Instagram post/reel URLs temporarily so users can review and remove unwanted URLs before sending
2. Save the user's API endpoint configuration (if customized) so they don't need to re-enter it each time
3. All data is stored locally using Chrome's storage API - no data is sent to external servers except the user's configured API endpoint

This permission is necessary to provide a seamless user experience where users can extract URLs, review them, remove unwanted ones, and then send the curated list to their Trend Spotter API. Without local storage, users would need to re-extract URLs every time they open the extension popup.
```

### sidePanel Justification (1000 chars max)

```
The extension requires "sidePanel" to enable selective video extraction from TikTok/Instagram saved collections. Users must see both the social media page AND extension controls simultaneously to select specific videos via checkmark buttons on thumbnails. The side panel stays open while scrolling through long saved lists, allowing users to build curated selections of 10-30+ videos across multiple pages without losing progress. Without the side panel, users would repeatedly open/close a popup for each video, making the process 10x slower and error-prone. The persistent side panel enables efficient bulk selection and is fundamental to the extension's core feature: selective extraction, not just bulk extraction. The side panel ONLY opens when users explicitly click the extension icon - it never opens automatically.
```

### scripting Justification (1000 chars max)

```
The extension requires "scripting" permission to inject a content script into the TikTok or Instagram page when the user clicks "Extract Saved URLs". This content script:

1. Scans the TikTok Saved/Favorites page or Instagram saved posts page for video/post links
2. Extracts video/post URLs from the page's DOM structure
3. Filters out videos/posts from the user's own profile (to only get content saved from other creators)
4. Returns the list of extracted URLs to the extension popup

The script only runs when explicitly triggered by the user clicking the extract button. It does not run automatically or continuously. This permission is essential for the extension's core functionality of extracting video URLs from TikTok pages and post/reel URLs from Instagram pages.
```

### Host Permission Justification (1000 chars max)

```
The extension requests host permission for "https://www.tiktok.com/*", "https://*.tiktok.com/*", "https://www.instagram.com/*", and "https://*.instagram.com/*" to:

1. Access TikTok pages when the user navigates to their Saved/Favorites page
2. Access Instagram pages when the user navigates to their saved posts page (instagram.com/USERNAME/saved/all-posts/)
3. Extract video/post URLs from the page content only when the user explicitly clicks the extension icon and initiates extraction
4. Filter out the user's own videos/posts by identifying their username from the page

The extension does NOT access TikTok or Instagram pages automatically. It only activates when:
- The user is on a TikTok or Instagram page
- The user clicks the extension icon
- The user clicks the "Extract Saved URLs" button

This permission is necessary because TikTok video URLs and Instagram post/reel URLs are embedded in the page's HTML structure, and the extension needs to read this structure to extract the URLs. The extension respects user privacy and only accesses pages when explicitly requested by the user.
```

## Remote Code Question

**Answer: No, I am not using Remote code**

**Justification (if asked):**
```
The extension does not use remote code. All JavaScript code is included in the extension package:
- popup.js: Extension popup logic (included in package)
- content.js: Content script for URL extraction (included in package)
- All code is bundled in the extension ZIP file

The extension only makes HTTP requests to the user's configured API endpoint (default: localhost) to send extracted URLs. These are standard fetch() API calls, not remote code execution.
```

## Data Usage Disclosures

### What user data do you plan to collect?

**Select the following (if applicable):**

- ✅ **Website content** - The extension extracts TikTok video URLs and Instagram post/reel URLs from the page content when the user explicitly requests it.

**Do NOT select:**
- ❌ Personally identifiable information
- ❌ Health information
- ❌ Financial and payment information
- ❌ Authentication information
- ❌ Personal communications
- ❌ Location
- ❌ Web history
- ❌ User activity

### Data Usage Explanation

**Website Content:**
The extension extracts TikTok video URLs from the Saved/Favorites page and Instagram post/reel URLs from the saved posts page when the user clicks the extract button. These URLs are:
- Stored locally in Chrome storage
- Only sent to the user's configured API endpoint (default: localhost)
- Not shared with third parties
- Not used for any purpose other than trend analysis

## Certifications

✅ **I do not sell or transfer user data to third parties, outside of the approved use cases**

✅ **I do not use or transfer user data for purposes that are unrelated to my item's single purpose**

✅ **I do not use or transfer user data to determine creditworthiness or for lending purposes**

## Privacy Policy URL

You need to create a privacy policy page and host it publicly. Example:

```
https://yourdomain.com/privacy-policy
```

Or if you don't have a domain yet, you can use:
- GitHub Pages
- Netlify
- Vercel
- Any free hosting service

### Privacy Policy Template

Create a page with this content:

```html
<!DOCTYPE html>
<html>
<head>
    <title>Privacy Policy - Trend Spotter Extension</title>
</head>
<body>
    <h1>Privacy Policy for Trend Spotter Extension</h1>
    <p><strong>Last updated:</strong> [Date]</p>
    
    <h2>Data Collection</h2>
    <p>This extension collects the following data:</p>
    <ul>
        <li><strong>TikTok Video URLs:</strong> When you click "Extract Saved URLs", the extension reads the current TikTok page to extract video URLs from your Saved/Favorites list.</li>
        <li><strong>Instagram Post/Reel URLs:</strong> When you click "Extract Saved URLs", the extension reads the current Instagram page to extract post/reel URLs from your saved posts (instagram.com/USERNAME/saved/all-posts/).</li>
        <li><strong>API Endpoint Configuration:</strong> If you customize the API endpoint, it is stored locally in your browser.</li>
    </ul>
    
    <h2>Data Storage</h2>
    <p>All data is stored locally in your browser using Chrome's storage API:</p>
    <ul>
        <li>Extracted URLs are stored locally until you clear them or send them to the API</li>
        <li>API endpoint configuration is stored locally for convenience</li>
        <li>No data is stored on external servers</li>
    </ul>
    
    <h2>Data Usage</h2>
    <p>The extension uses collected data as follows:</p>
    <ul>
        <li>Extracted URLs are only sent to your configured API endpoint (default: localhost)</li>
        <li>No data is shared with third parties</li>
        <li>No data is used for advertising or tracking</li>
        <li>No data is sold or monetized</li>
    </ul>
    
    <h2>Data Access</h2>
    <p>The extension only accesses:</p>
    <ul>
        <li>TikTok pages when you explicitly click the extension icon and initiate extraction</li>
        <li>Instagram pages when you explicitly click the extension icon and initiate extraction</li>
        <li>No automatic data collection</li>
        <li>No background monitoring</li>
    </ul>
    
    <h2>Your Rights</h2>
    <p>You can:</p>
    <ul>
        <li>Clear all stored data using the "Clear" button in the extension</li>
        <li>Remove individual URLs before sending</li>
        <li>Uninstall the extension at any time (this removes all local data)</li>
    </ul>
    
    <h2>Contact</h2>
    <p>If you have questions about this privacy policy, please contact: [Your Email]</p>
</body>
</html>
```

### sidePanel (Copy this):
```
The extension requires "sidePanel" to enable selective video extraction from TikTok/Instagram saved collections. Users must see both the social media page AND extension controls simultaneously to select specific videos via checkmark buttons on thumbnails. The side panel stays open while scrolling through long saved lists, allowing users to build curated selections of 10-30+ videos across multiple pages without losing progress. Without the side panel, users would repeatedly open/close a popup for each video, making the process 10x slower. The side panel is fundamental to the extension's core feature: selective extraction, not just bulk extraction. It ONLY opens when users explicitly click the extension icon - never automatically.
```

## Quick Copy-Paste Justifications

### activeTab (Copy this):
```
The extension requires "activeTab" to access the current TikTok or Instagram tab when the user clicks the extension icon. It extracts video/post URLs from the TikTok Saved/Favorites page or Instagram saved posts page only when the user explicitly initiates extraction by clicking the "Extract Saved URLs" button. The extension does NOT access tabs automatically or without user interaction. This permission is essential for extracting bookmarked TikTok video URLs and Instagram post/reel URLs from the user's saved content.
```

### storage (Copy this):
```
The extension uses "storage" to save extracted TikTok video URLs and Instagram post/reel URLs locally so users can review and remove unwanted URLs before sending. It also saves the user's API endpoint configuration for convenience. All data is stored locally using Chrome's storage API - no data is sent to external servers except the user's configured API endpoint. This permission is necessary to provide a seamless experience where users can extract, review, and curate URLs before sending them.
```

### scripting (Copy this):
```
The extension requires "scripting" to inject a content script into the TikTok or Instagram page when the user clicks "Extract Saved URLs". The script scans the Saved/Favorites page (TikTok) or saved posts page (Instagram) for video/post links, extracts URLs, and filters out the user's own content. The script only runs when explicitly triggered by the user clicking the extract button - it does not run automatically. This permission is essential for extracting video URLs from TikTok pages and post/reel URLs from Instagram pages.
```

### Host Permission (Copy this):
```
The extension requests host permission for TikTok and Instagram domains to access Saved/Favorites pages (TikTok) or saved posts pages (Instagram) when the user explicitly clicks the extension icon and initiates extraction. The extension does NOT access TikTok or Instagram pages automatically. It only activates when the user is on a TikTok or Instagram page, clicks the extension icon, and clicks "Extract Saved URLs". This permission is necessary because TikTok video URLs and Instagram post/reel URLs are embedded in the page's HTML, and the extension needs to read this structure to extract URLs when requested by the user.
```

