// Content script runs on TikTok and Instagram pages
// This script helps identify when we're on a saved/favorites page
// and can assist with URL extraction

(function() {
  'use strict';
  
  // Listen for messages from popup
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'extractUrls') {
      const platform = window.location.href.includes('instagram.com') ? 'instagram' : 'tiktok';
      if (platform === 'instagram') {
        const urls = extractInstagramUrls();
        sendResponse({ urls: urls });
      } else {
        const urls = extractTikTokUrls();
        sendResponse({ urls: urls });
      }
    }
    return true; // Keep channel open for async response
  });
  
  function extractInstagramUrls() {
    const urls = new Set();
    
    // Check if we're on a saved page
    const currentUrl = window.location.href;
    const isSavedPage = currentUrl.includes('/saved') || 
                       currentUrl.includes('/saved/') ||
                       currentUrl.includes('/saved/all-posts') ||
                       currentUrl.includes('/saved/all-posts/');
    
    // Get current user's username to filter out own posts
    let currentUsername = null;
    try {
      // Try multiple methods to get username
      const navLinks = document.querySelectorAll('a[href^="/"]');
      for (const link of navLinks) {
        const href = link.getAttribute('href');
        if (href) {
          const match = href.match(/^\/([^\/]+)\/?$/);
          if (match) {
            const potentialUsername = match[1];
            // Skip common non-username paths
            if (!potentialUsername.includes('explore') && 
                !potentialUsername.includes('direct') && 
                !potentialUsername.includes('saved') &&
                !potentialUsername.includes('accounts') &&
                !potentialUsername.includes('reels') &&
                !potentialUsername.includes('p') &&
                !potentialUsername.includes('tv') &&
                potentialUsername.length > 0) {
              currentUsername = potentialUsername;
              break;
            }
          }
        }
      }
      
      if (!currentUsername) {
        const urlMatch = currentUrl.match(/instagram\.com\/([^\/]+)\/?$/);
        if (urlMatch && !urlMatch[1].includes('explore') && !urlMatch[1].includes('direct') && !urlMatch[1].includes('saved')) {
          currentUsername = urlMatch[1];
        }
      }
    } catch (e) {
      console.log('Could not determine current username:', e);
    }
    
    // Find all post/reel links using multiple selectors
    const allSelectors = [
      'a[href*="/p/"]',
      'a[href*="/reel/"]',
      'a[href*="/tv/"]',
      'article a[href*="/p/"]',
      'article a[href*="/reel/"]',
      'div[role="button"] a[href*="/p/"]',
      'div[role="button"] a[href*="/reel/"]'
    ];
    
    const allLinks = new Set();
    allSelectors.forEach(selector => {
      try {
        const links = document.querySelectorAll(selector);
        links.forEach(link => {
          const href = link.getAttribute('href');
          if (href) {
            allLinks.add(link);
          }
        });
      } catch (e) {
        console.log('Selector error:', selector, e);
      }
    });
    
    allLinks.forEach(link => {
      const href = link.getAttribute('href');
      if (href) {
        const postMatch = href.match(/\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
        if (postMatch) {
          const fullUrl = href.startsWith('http') ? href : `https://www.instagram.com${href}`;
          const cleanUrl = fullUrl.split('?')[0].replace(/\/$/, '');
          urls.add(cleanUrl);
        }
      }
    });
    
    return {
      urls: Array.from(urls),
      currentUsername: currentUsername,
      isSavedPage: isSavedPage
    };
  }
  
  function extractTikTokUrls() {
    const urls = new Set();
    
    // Check if we're on a saved/favorites page
    const currentUrl = window.location.href;
    const isSavedPage = currentUrl.includes('/favorite') || 
                       currentUrl.includes('/saved') ||
                       currentUrl.includes('/bookmark');
    
    // Get current user's username to filter out own videos
    let currentUsername = null;
    try {
      const profileLink = document.querySelector('a[href^="/@"]');
      if (profileLink) {
        const profileHref = profileLink.getAttribute('href');
        const match = profileHref.match(/\/@([^\/]+)/);
        if (match) {
          currentUsername = match[1];
        }
      }
      
      if (!currentUsername) {
        const urlMatch = currentUrl.match(/\/@([^\/]+)/);
        if (urlMatch) {
          currentUsername = urlMatch[1];
        }
      }
    } catch (e) {
      console.log('Could not determine current username:', e);
    }
    
    // Find all video links and filter out own videos
    const videoLinks = document.querySelectorAll('a[href*="/video/"]');
    videoLinks.forEach(link => {
      const href = link.getAttribute('href');
      if (href && href.includes('/video/')) {
        const fullUrl = href.startsWith('http') ? href : `https://www.tiktok.com${href}`;
        const match = fullUrl.match(/(https:\/\/www\.tiktok\.com\/@([^\/]+)\/video\/(\d+))/);
        
        if (match) {
          const videoUsername = match[2];
          // Filter out videos from current user's own profile
          if (!currentUsername || videoUsername !== currentUsername) {
            urls.add(match[1]);
          }
        } else {
          // Fallback: check username in path
          const urlParts = fullUrl.split('/video/');
          if (urlParts.length === 2) {
            const beforeVideo = urlParts[0];
            const usernameMatch = beforeVideo.match(/@([^\/]+)$/);
            if (usernameMatch) {
              const videoUsername = usernameMatch[1];
              if (!currentUsername || videoUsername !== currentUsername) {
                urls.add(fullUrl.split('?')[0]);
              }
            }
          }
        }
      }
    });
    
    return {
      urls: Array.from(urls),
      currentUsername: currentUsername,
      isSavedPage: isSavedPage
    };
  }
})();

