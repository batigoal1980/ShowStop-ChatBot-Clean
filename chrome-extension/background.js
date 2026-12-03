// Background service worker for Chrome extension
// Handles opening the side panel when extension icon is clicked

chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ windowId: tab.windowId });
});

