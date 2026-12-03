# Chrome Extension v1.4.1 - Release Notes

## Release Date
January 5, 2026

## Changes in This Version

### 🔄 Domain Update
- **Updated API endpoint** from `showstopchat.up.railway.app` to `app.showstop.ai`
- All API calls now use the new custom domain
- Updated host permissions in manifest.json to include `app.showstop.ai`

### 📝 Files Changed
- `manifest.json` - Updated version to 1.4.1 and host permissions
- `popup.js` - Updated all API URLs to use new domain (9 occurrences)

### ✅ What's Included
- Side panel functionality (v1.4.0)
- Individual video selection with 30-video limit
- Improved workflow guidance
- Updated domain configuration

## Submission Notes

### For Chrome Web Store Submission:
1. Upload `trend-spotter-extension-v1.4.1.zip`
2. Version number: **1.4.1**
3. Release notes: "Updated API endpoint to use custom domain app.showstop.ai"

### Testing Checklist
- [ ] Verify extension connects to `app.showstop.ai`
- [ ] Test video extraction from TikTok
- [ ] Test video extraction from Instagram
- [ ] Test individual video selection
- [ ] Test "Extract Selected Videos" button
- [ ] Test "Extract All Videos" button
- [ ] Verify side panel opens correctly
- [ ] Test authentication flow

## Previous Versions
- **v1.4.0** - Side panel conversion, individual video selection
- **v1.2.1** - Bug fixes
- **v1.2.0** - Initial side panel support
- **v1.1.0** - Initial release

