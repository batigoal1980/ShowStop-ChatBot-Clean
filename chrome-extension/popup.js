// Authentication functions
async function getApiBaseUrl() {
  // Always use production API base URL
  return 'https://app.showstop.ai';
}

async function getAuthStatus() {
  try {
    const baseUrl = await getApiBaseUrl();
    const response = await fetch(`${baseUrl}/api/auth/status`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      }
    });
    
    if (response.ok) {
      const data = await response.json();
      return data;
    }
    return { authenticated: false };
  } catch (error) {
    console.error('Error checking auth status:', error);
    return { authenticated: false };
  }
}

async function sendVerificationCode(email) {
  try {
    const baseUrl = await getApiBaseUrl();
    const response = await fetch(`${baseUrl}/api/auth/send-code`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email })
    });
    
    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error sending verification code:', error);
    return { success: false, error: error.message };
  }
}

async function verifyCode(email, code) {
  try {
    const baseUrl = await getApiBaseUrl();
    const response = await fetch(`${baseUrl}/api/auth/verify-code`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, code })
    });
    
    const data = await response.json();
    if (data.success && data.user) {
      // Store user email
      await chrome.storage.local.set({ userEmail: data.user.email });
    }
    return data;
  } catch (error) {
    console.error('Error verifying code:', error);
    return { success: false, error: error.message };
  }
}

async function logout() {
  try {
    const baseUrl = await getApiBaseUrl();
    await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      }
    });
  } catch (error) {
    console.error('Error logging out:', error);
  }
  
  // Clear all auth-related storage
  await chrome.storage.local.remove(['userEmail', 'pendingEmail', 'codeSent']);
  showLoginSection();
}

async function getUserId() {
  const result = await chrome.storage.local.get(['userEmail']);
  return result.userEmail || null;
}

async function showLoginSection() {
  const loginSection = document.getElementById('loginSection');
  const mainContent = document.getElementById('mainContent');
  const userInfo = document.getElementById('userInfo');
  const emailInput = document.getElementById('emailInput');
  const codeInput = document.getElementById('codeInput');
  const codeSection = document.getElementById('codeSection');
  const loginStatus = document.getElementById('loginStatus');
  
  if (loginSection) loginSection.style.display = 'block';
  if (mainContent) mainContent.style.display = 'none';
  if (userInfo) userInfo.style.display = 'none';
  
  // Check if we have a pending code (user switched tabs)
  const result = await chrome.storage.local.get(['pendingEmail', 'codeSent']);
  if (result.codeSent && result.pendingEmail) {
    // Restore state - show code input
    if (emailInput) {
      emailInput.value = result.pendingEmail;
      emailInput.disabled = true; // Don't allow changing email
    }
    if (codeSection) codeSection.style.display = 'block';
    if (loginStatus) {
      loginStatus.textContent = `✅ Verification code sent to ${result.pendingEmail}`;
      loginStatus.className = 'status-message status-success';
    }
    if (codeInput) codeInput.focus();
  } else {
    // Fresh login
    if (codeSection) codeSection.style.display = 'none';
    if (emailInput) {
      emailInput.value = '';
      emailInput.disabled = false;
    }
    if (codeInput) codeInput.value = '';
    if (loginStatus) loginStatus.textContent = '';
  }
}

function showMainContent(userEmail) {
  document.getElementById('loginSection').style.display = 'none';
  document.getElementById('mainContent').style.display = 'block';
  document.getElementById('userInfo').style.display = 'block';
  document.getElementById('userEmail').textContent = `Logged in as: ${userEmail}`;
}

// Initialize authentication on popup open
async function initAuth() {
  const authStatus = await getAuthStatus();
  if (authStatus.authenticated && authStatus.user) {
    await chrome.storage.local.set({ userEmail: authStatus.user.email });
    // Clear any pending code state when authenticated
    await chrome.storage.local.remove(['pendingEmail', 'codeSent']);
    showMainContent(authStatus.user.email);
  } else {
    // Check if we have stored email (might be logged in but session expired)
    const result = await chrome.storage.local.get(['userEmail']);
    if (result.userEmail) {
      // Try to check status again or show login
      await showLoginSection();
    } else {
      await showLoginSection();
    }
  }
}

// Get default API URL from storage or use production
async function getApiUrl() {
  const result = await chrome.storage.local.get(['apiUrl']);
  const savedUrl = result.apiUrl || '';
  
  // If saved URL exists and is valid, use it
  if (savedUrl && savedUrl.trim()) {
    return normalizeApiUrl(savedUrl);
  }
  
    return 'https://app.showstop.ai/api/trend-spotter/process';
}

// Normalize API URL - ensure it has the correct endpoint path
function normalizeApiUrl(url) {
  if (!url || !url.trim()) {
    return 'https://app.showstop.ai/api/trend-spotter/process';
  }
  
  url = url.trim();
  
  // Remove trailing slash
  url = url.replace(/\/+$/, '');
  
  // If URL already has the correct full path, return it
  if (url.endsWith('/api/trend-spotter/process')) {
    return url;
  }
  
  // If it ends with /process but wrong path, fix it
  if (url.endsWith('/process')) {
    // Check if it's /trend-spotter/process (wrong) or /api/trend-spotter/process (correct)
    if (url.includes('/trend-spotter/process') && !url.includes('/api/trend-spotter/process')) {
      // Replace /trend-spotter/process with /api/trend-spotter/process
      url = url.replace('/trend-spotter/process', '/api/trend-spotter/process');
      return url;
    }
    return url;
  }
  
  // If it ends with /trend-spotter (without /process), replace with correct path
  if (url.endsWith('/trend-spotter')) {
    url = url.replace('/trend-spotter', '/api/trend-spotter/process');
    return url;
  }
  
  // If it ends with /api/trend-spotter, add /process
  if (url.endsWith('/api/trend-spotter')) {
    url = url + '/process';
    return url;
  }
  
  // If it's just a base URL (like http://localhost:3000), add full path
  if (!url.includes('/api/trend-spotter') && !url.includes('/trend-spotter')) {
    // Check if it's a valid base URL (has protocol and domain)
    if (url.match(/^https?:\/\/[^\/]+$/)) {
      url = url + '/api/trend-spotter/process';
      return url;
    }
  }
  
  // If we get here and it doesn't have the correct path, try to fix it
  if (!url.includes('/api/trend-spotter/process')) {
    // Extract base URL
    const baseMatch = url.match(/^(https?:\/\/[^\/]+)/);
    if (baseMatch) {
      return baseMatch[1] + '/api/trend-spotter/process';
    }
  }
  
  return url;
}

// Save API URL to storage
async function saveApiUrl(url) {
  await chrome.storage.local.set({ apiUrl: url });
}

// Convert backend API URL to frontend page URL
function getFrontendUrl(apiUrl) {
  if (!apiUrl) {
    // Default to production if no URL provided
    return 'https://app.showstop.ai/trend-spotter';
  }
  
  try {
    const url = new URL(apiUrl);
    const hostname = url.hostname;
    const protocol = url.protocol;
    const port = url.port;
    
    // If it's localhost:5001 or 127.0.0.1:5001, convert to port 3000 (dev mode)
    if ((hostname === 'localhost' || hostname === '127.0.0.1') && (port === '5001' || port === '5000')) {
      return `${protocol}//${hostname}:3000/trend-spotter`;
    }
    
    // For production URLs (not localhost), use the same host but different path
    // The frontend and backend are typically on the same domain in production
    // Remove /api/trend-spotter/process and add /trend-spotter
    const baseUrl = apiUrl.replace('/api/trend-spotter/process', '').replace(/\/$/, '');
    return `${baseUrl}/trend-spotter`;
  } catch (e) {
    // Fallback to production
    return 'https://app.showstop.ai/trend-spotter';
  }
}

// Selection mode state
let selectionModeActive = false;
let selectedVideoUrls = new Set();

// Enable/disable select mode on the page
async function toggleSelectMode() {
  const selectModeBtn = document.getElementById('selectModeBtn');
  const selectionStatus = document.getElementById('selectionStatus');
  const selectedCount = document.getElementById('selectedCount');
  
  if (!selectModeBtn || !selectionStatus || !selectedCount) {
    console.error('Required elements not found for select mode');
    return;
  }
  
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tabs || tabs.length === 0) {
      throw new Error('No active tab found. Please open TikTok or Instagram in a tab.');
    }
    
    const tab = tabs[0];
    
    if (!tab || !tab.id) {
      throw new Error('No active tab found. Please open TikTok or Instagram in a tab.');
    }
    
    // Check if tab is still valid and get fresh tab info
    let currentTab;
    try {
      currentTab = await chrome.tabs.get(tab.id);
    } catch (e) {
      throw new Error('Tab is no longer available. Please refresh the page and try again.');
    }
    
    if (!currentTab.url) {
      throw new Error('Tab URL is not available. Please wait for the page to load.');
    }
    
    // Check if URL is a valid web page (not chrome:// or about:)
    if (currentTab.url.startsWith('chrome://') || currentTab.url.startsWith('chrome-extension://') || currentTab.url.startsWith('about:')) {
      throw new Error('Cannot inject script on this page. Please navigate to tiktok.com or instagram.com.');
    }
    
    const isTikTok = currentTab.url.includes('tiktok.com');
    const isInstagram = currentTab.url.includes('instagram.com');
    
    if (!isTikTok && !isInstagram) {
      throw new Error('Please navigate to tiktok.com or instagram.com first');
    }
    
    selectionModeActive = !selectionModeActive;
    
    // Inject or remove select buttons
    try {
      await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: function(enable, platform) {
        // Remove existing select buttons
        document.querySelectorAll('.trend-spotter-select-btn').forEach(btn => btn.remove());
        document.querySelectorAll('.trend-spotter-selected').forEach(el => {
          el.classList.remove('trend-spotter-selected');
        });
        
        // Clear periodic check if disabling
        if (window.trendSpotterPeriodicCheck) {
          clearInterval(window.trendSpotterPeriodicCheck);
          window.trendSpotterPeriodicCheck = null;
        }
        
        if (!enable) {
          return; // Just removing, done
        }
        
        // Add select buttons to videos
        function addSelectButtons() {
          // Process all buttons - no limit for selection mode
          let processedCount = 0;
          
          if (platform === 'tiktok') {
            // TikTok: Find video containers
            const videoContainers = document.querySelectorAll('a[href*="/video/"]');
            videoContainers.forEach(link => {
              if (link.querySelector('.trend-spotter-select-btn')) return; // Already has button
              processedCount++;
              
              const href = link.getAttribute('href') || link.href;
              if (href && href.includes('/video/')) {
                const fullUrl = href.startsWith('http') ? href : `https://www.tiktok.com${href}`;
                const match = fullUrl.match(/(https:\/\/www\.tiktok\.com\/@([^\/]+)\/video\/(\d+))/);
                
                if (match) {
                  // Create select button
                  const selectBtn = document.createElement('button');
                  selectBtn.className = 'trend-spotter-select-btn';
                  selectBtn.innerHTML = '✓';
                  selectBtn.title = 'Select this video';
                  selectBtn.style.cssText = `
                    position: absolute;
                    top: 10px;
                    right: 10px;
                    width: 32px;
                    height: 32px;
                    border-radius: 50%;
                    background: rgba(102, 126, 234, 0.9);
                    color: white;
                    border: 2px solid white;
                    cursor: pointer;
                    font-size: 18px;
                    font-weight: bold;
                    z-index: 10000;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    box-shadow: 0 2px 8px rgba(0,0,0,0.3);
                    transition: all 0.2s;
                  `;
                  
                  selectBtn.onmouseover = function() {
                    this.style.transform = 'scale(1.1)';
                    this.style.background = 'rgba(102, 126, 234, 1)';
                  };
                  selectBtn.onmouseout = function() {
                    if (!this.classList.contains('selected')) {
                      this.style.transform = 'scale(1)';
                      this.style.background = 'rgba(102, 126, 234, 0.9)';
                    }
                  };
                  
                  selectBtn.onclick = async function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    const isSelected = this.classList.contains('selected');
                    const videoUrl = match[1];
                    
                    if (isSelected) {
                      this.classList.remove('selected');
                      this.style.background = 'rgba(102, 126, 234, 0.9)';
                      link.classList.remove('trend-spotter-selected');
                      // Remove from storage
                      const result = await chrome.storage.local.get(['selectedVideos']);
                      const selected = new Set(result.selectedVideos || []);
                      selected.delete(videoUrl);
                      await chrome.storage.local.set({ selectedVideos: Array.from(selected) });
                    } else {
                      this.classList.add('selected');
                      this.style.background = 'rgba(16, 185, 129, 0.9)';
                      link.classList.add('trend-spotter-selected');
                      // Add to storage
                      const result = await chrome.storage.local.get(['selectedVideos']);
                      const selected = new Set(result.selectedVideos || []);
                      selected.add(videoUrl);
                      await chrome.storage.local.set({ selectedVideos: Array.from(selected) });
                    }
                  };
                  
                  // Make parent container relative if not already
                  const container = link.closest('[class*="Div"], [class*="Container"], [class*="Item"]') || link.parentElement;
                  if (container && getComputedStyle(container).position === 'static') {
                    container.style.position = 'relative';
                  }
                  
                  // Insert button
                  if (container) {
                    container.appendChild(selectBtn);
                  } else {
                    link.style.position = 'relative';
                    link.appendChild(selectBtn);
                  }
                }
              }
            });
          } else if (platform === 'instagram') {
            // Instagram: Find post/reel links
            const postLinks = document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"], a[href*="/tv/"]');
            console.log('Instagram: Found', postLinks.length, 'post links');
            
            postLinks.forEach((link, index) => {
              
              const href = link.getAttribute('href');
              if (!href) return;
              
              const postMatch = href.match(/\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
              if (!postMatch) return;
              
              const fullUrl = href.startsWith('http') ? href : `https://www.instagram.com${href}`;
              const cleanUrl = fullUrl.split('?')[0].replace(/\/$/, '');
              const postId = postMatch[2]; // Unique post ID
              
              // Check if button already exists for this specific post
              const existingBtn = document.querySelector('.trend-spotter-select-btn[data-post-id="' + postId + '"]');
              if (existingBtn) {
                console.log('Instagram: Button already exists for post', postId);
                return; // Already has button
              }
              
              processedCount++;
              console.log('Instagram: Processing post', index + 1, 'ID:', postId);
              
              // Find the best container for this specific post
              // Instagram saved posts: each post is typically in its own grid cell
              let container = null;
              
              // Strategy 1: Look for article tag (most reliable for Instagram)
              container = link.closest('article');
              
              // Strategy 2: For Instagram saved grid, find the grid cell
              // Instagram uses a structure like: grid container > grid items (each post)
              if (!container || container === document.body) {
                // Find the grid container first
                let gridContainer = link.closest('[style*="display: grid"], [style*="display:grid"]');
                if (!gridContainer) {
                  // Look for parent with grid display
                  let current = link.parentElement;
                  for (let i = 0; i < 8 && current; i++) {
                    const style = getComputedStyle(current);
                    if (style.display === 'grid') {
                      gridContainer = current;
                      break;
                    }
                    current = current.parentElement;
                  }
                }
                
                // Now find which grid cell contains our link
                if (gridContainer) {
                  // Find the direct child of grid that contains our link
                  for (const child of Array.from(gridContainer.children)) {
                    if (child.contains(link)) {
                      container = child;
                      break;
                    }
                  }
                }
              }
              
              // Strategy 3: Find parent div that looks like a post container
              if (!container || container === document.body) {
                let current = link.parentElement;
                for (let i = 0; i < 6 && current && current !== document.body; i++) {
                  // Check if this looks like a post container
                  const rect = current.getBoundingClientRect();
                  // Post containers are usually square-ish and have reasonable size
                  if (rect.width > 100 && rect.height > 100 && Math.abs(rect.width - rect.height) < rect.width * 0.5) {
                    container = current;
                    break;
                  }
                  current = current.parentElement;
                }
              }
              
              // Strategy 4: Use link's parent as last resort
              if (!container || container === document.body) {
                container = link.parentElement;
              }
              
              // Make container positioned if needed
              if (container && container !== document.body) {
                const containerStyle = getComputedStyle(container);
                if (containerStyle.position === 'static') {
                  container.style.position = 'relative';
                  container.style.zIndex = '1'; // Ensure it's above other elements
                }
                
                // Double-check: make sure this container doesn't already have a button for a different post
                const existingBtnInContainer = container.querySelector('.trend-spotter-select-btn');
                if (existingBtnInContainer) {
                  const existingPostId = existingBtnInContainer.getAttribute('data-post-id');
                  if (existingPostId !== postId) {
                    // This container already has a button for a different post
                    // Try to find a more specific container
                    let moreSpecificContainer = link.parentElement;
                    if (moreSpecificContainer && moreSpecificContainer !== container) {
                      moreSpecificContainer.style.position = 'relative';
                      container = moreSpecificContainer;
                    }
                  } else {
                    // Button already exists for this post, skip
                    console.log('Instagram: Button already in container for post', postId);
                    return;
                  }
                }
              }
              
              // Create select button
              const selectBtn = document.createElement('button');
              selectBtn.className = 'trend-spotter-select-btn';
              selectBtn.setAttribute('data-post-id', postId); // Unique identifier
              selectBtn.setAttribute('data-post-url', cleanUrl); // Store URL
              selectBtn.innerHTML = '✓';
              selectBtn.title = 'Select this post/reel';
              selectBtn.style.cssText = `
                position: absolute;
                top: 10px;
                right: 10px;
                width: 32px;
                height: 32px;
                border-radius: 50%;
                background: rgba(102, 126, 234, 0.9);
                color: white;
                border: 2px solid white;
                cursor: pointer;
                font-size: 18px;
                font-weight: bold;
                z-index: 10000;
                display: flex;
                align-items: center;
                justify-content: center;
                box-shadow: 0 2px 8px rgba(0,0,0,0.3);
                transition: all 0.2s;
              `;
              
              selectBtn.onmouseover = function() {
                this.style.transform = 'scale(1.1)';
                this.style.background = 'rgba(102, 126, 234, 1)';
              };
              selectBtn.onmouseout = function() {
                if (!this.classList.contains('selected')) {
                  this.style.transform = 'scale(1)';
                  this.style.background = 'rgba(102, 126, 234, 0.9)';
                }
              };
              
              selectBtn.onclick = async function(e) {
                e.preventDefault();
                e.stopPropagation();
                const isSelected = this.classList.contains('selected');
                
                if (isSelected) {
                  this.classList.remove('selected');
                  this.style.background = 'rgba(102, 126, 234, 0.9)';
                  link.classList.remove('trend-spotter-selected');
                  // Remove from storage
                  const result = await chrome.storage.local.get(['selectedVideos']);
                  const selected = new Set(result.selectedVideos || []);
                  selected.delete(cleanUrl);
                  await chrome.storage.local.set({ selectedVideos: Array.from(selected) });
                  chrome.storage.local.set({ _selectionUpdate: Date.now() });
                } else {
                  this.classList.add('selected');
                  this.style.background = 'rgba(16, 185, 129, 0.9)';
                  link.classList.add('trend-spotter-selected');
                  // Add to storage
                  const result = await chrome.storage.local.get(['selectedVideos']);
                  const selected = new Set(result.selectedVideos || []);
                  selected.add(cleanUrl);
                  await chrome.storage.local.set({ selectedVideos: Array.from(selected) });
                  chrome.storage.local.set({ _selectionUpdate: Date.now() });
                }
              };
              
              // Insert button into container
              if (container && container !== document.body) {
                container.appendChild(selectBtn);
                console.log('Instagram: Button added to container for post', postId, 'Container tag:', container.tagName);
              } else {
                console.warn('Instagram: Could not find valid container for post', postId);
              }
            });
            
            console.log('Instagram: Total buttons added:', processedCount);
          }
        }
        
        // Initial add
        addSelectButtons();
        
        // Restore selected state from storage
        chrome.storage.local.get(['selectedVideos'], (result) => {
          const selected = new Set(result.selectedVideos || []);
          document.querySelectorAll('.trend-spotter-select-btn').forEach(btn => {
            const postUrl = btn.getAttribute('data-post-url');
            if (postUrl && selected.has(postUrl)) {
              btn.classList.add('selected');
              btn.style.background = 'rgba(16, 185, 129, 0.9)';
              // Find associated link and mark it
              const container = btn.parentElement;
              const link = container.querySelector('a[href*="/p/"], a[href*="/reel/"], a[href*="/tv/"]');
              if (link) {
                link.classList.add('trend-spotter-selected');
              }
            }
          });
        });
        
        // Watch for new videos loaded dynamically (throttled to prevent performance issues)
        let observerTimeout;
        let isProcessing = false;
        const observer = new MutationObserver(() => {
          // Throttle: only run every 500ms and skip if already processing
          if (isProcessing) return;
          clearTimeout(observerTimeout);
          observerTimeout = setTimeout(() => {
            isProcessing = true;
            addSelectButtons(); // Process all buttons, not just new ones
            setTimeout(() => { isProcessing = false; }, 200);
          }, 500);
        });
        
        // Observe the entire body to catch all new content
        const targetNode = document.body;
        if (targetNode) {
          observer.observe(targetNode, {
            childList: true,
            subtree: true // Watch all descendants to catch lazy-loaded content
          });
        }
        
        // Also run addSelectButtons periodically to catch any missed buttons
        const periodicCheck = setInterval(() => {
          if (enable) {
            addSelectButtons();
          } else {
            clearInterval(periodicCheck);
          }
        }, 2000); // Check every 2 seconds
        
        // Store interval for cleanup
        window.trendSpotterPeriodicCheck = periodicCheck;
        
        // Store observer for cleanup
        window.trendSpotterObserver = observer;
      },
      args: [selectionModeActive, isTikTok ? 'tiktok' : 'instagram']
    });
    } catch (injectError) {
      // If injection fails, revert selection mode state
      selectionModeActive = !selectionModeActive;
      if (injectError.message.includes('Frame') || injectError.message.includes('removed')) {
        throw new Error('Page was closed or navigated. Please refresh the page and try again.');
      }
      throw injectError;
    }
    
    if (selectionModeActive) {
      selectModeBtn.innerHTML = '<span class="btn-icon">✗</span> Disable Select Mode';
      selectModeBtn.classList.remove('btn-primary');
      selectModeBtn.classList.add('btn-secondary');
      selectionStatus.style.display = 'block';
      const extractSelectedBtn = document.getElementById('extractSelectedBtn');
      if (extractSelectedBtn) extractSelectedBtn.style.display = 'block';
      // Load existing selections
      const result = await chrome.storage.local.get(['selectedVideos']);
      selectedVideoUrls = new Set(result.selectedVideos || []);
      updateSelectionCount();
      
      // Set up storage listener to update count
      const storageListener = (changes, areaName) => {
        if (areaName === 'local') {
          if (changes.selectedVideos) {
            selectedVideoUrls = new Set(changes.selectedVideos.newValue || []);
            updateSelectionCount();
          } else if (changes._selectionUpdate) {
            // Triggered by selection button clicks - refresh from storage
            chrome.storage.local.get(['selectedVideos'], (result) => {
              selectedVideoUrls = new Set(result.selectedVideos || []);
              updateSelectionCount();
            });
          }
        }
      };
      chrome.storage.onChanged.addListener(storageListener);
      
      // Store listener for cleanup
      window.trendSpotterStorageListener = storageListener;
      
      // Also set up periodic update check (every 2 seconds) as backup
      const countUpdateInterval = setInterval(() => {
        if (selectionModeActive) {
          chrome.storage.local.get(['selectedVideos'], (result) => {
            const count = result.selectedVideos ? result.selectedVideos.length : 0;
            const selectedCount = document.getElementById('selectedCount');
            if (selectedCount) {
              selectedCount.textContent = count;
            }
          });
        }
      }, 2000);
      
      // Store interval for cleanup
      window.trendSpotterCountInterval = countUpdateInterval;
    } else {
      selectModeBtn.innerHTML = '<span class="btn-icon">✓</span> Enable Select Mode';
      selectModeBtn.classList.remove('btn-secondary');
      selectModeBtn.classList.add('btn-primary');
      selectionStatus.style.display = 'none';
      const extractSelectedBtn = document.getElementById('extractSelectedBtn');
      if (extractSelectedBtn) extractSelectedBtn.style.display = 'none';
      selectedVideoUrls.clear();
      await chrome.storage.local.remove(['selectedVideos']);
      
      // Remove storage listener
      if (window.trendSpotterStorageListener) {
        chrome.storage.onChanged.removeListener(window.trendSpotterStorageListener);
        window.trendSpotterStorageListener = null;
      }
      
      // Clear count update interval
      if (window.trendSpotterCountInterval) {
        clearInterval(window.trendSpotterCountInterval);
        window.trendSpotterCountInterval = null;
      }
      
      // Clear periodic check (injected script will handle this, but just in case)
      // The injected script cleanup happens when enable=false is passed
    }
    
  } catch (error) {
    console.error('Error toggling select mode:', error);
    // Revert selection mode state on error
    selectionModeActive = !selectionModeActive;
    
    // Update UI to reflect reverted state
    const selectModeBtn = document.getElementById('selectModeBtn');
    const selectionStatus = document.getElementById('selectionStatus');
    const extractSelectedBtn = document.getElementById('extractSelectedBtn');
    
    if (selectModeBtn) {
      if (selectionModeActive) {
        selectModeBtn.innerHTML = '<span class="btn-icon">✗</span> Disable Select Mode';
        selectModeBtn.classList.remove('btn-primary');
        selectModeBtn.classList.add('btn-secondary');
        if (selectionStatus) selectionStatus.style.display = 'block';
        if (extractSelectedBtn) extractSelectedBtn.style.display = 'block';
      } else {
        selectModeBtn.innerHTML = '<span class="btn-icon">✓</span> Enable Select Mode';
        selectModeBtn.classList.remove('btn-secondary');
        selectModeBtn.classList.add('btn-primary');
        if (selectionStatus) selectionStatus.style.display = 'none';
        if (extractSelectedBtn) extractSelectedBtn.style.display = 'none';
      }
    }
    
    // Show user-friendly error message
    const errorMessage = error.message || 'An error occurred. Please try again.';
    alert(`Error: ${errorMessage}`);
  }
}

// Update selection count display
function updateSelectionCount() {
  const selectedCount = document.getElementById('selectedCount');
  if (selectedCount) {
    // Get from storage to ensure accurate count
    chrome.storage.local.get(['selectedVideos'], (result) => {
      const count = result.selectedVideos ? result.selectedVideos.length : selectedVideoUrls.size;
      selectedCount.textContent = count;
    });
  }
}

// Listen for selection messages from injected script
// Note: This needs to be set up in the popup context
// We'll handle this via storage updates instead

// Extract URLs from current tab
async function extractUrls() {
  const statusEl = document.getElementById('extractStatus');
  const extractBtn = document.getElementById('extractBtn');
  
  try {
    statusEl.textContent = 'Extracting URLs...';
    statusEl.className = 'status-message status-info';
    extractBtn.disabled = true;

    // Get current active tab
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tabs || tabs.length === 0) {
      throw new Error('No active tab found. Please open TikTok or Instagram in a tab.');
    }
    
    const tab = tabs[0];
    
    if (!tab || !tab.id) {
      throw new Error('No active tab found. Please open TikTok or Instagram in a tab.');
    }
    
    // Verify tab is still valid
    let currentTab;
    try {
      currentTab = await chrome.tabs.get(tab.id);
    } catch (e) {
      throw new Error('Tab is no longer available. Please refresh the page and try again.');
    }
    
    if (!currentTab.url) {
      throw new Error('Tab URL is not available. Please wait for the page to load.');
    }
    
    const isTikTok = currentTab.url.includes('tiktok.com');
    const isInstagram = currentTab.url.includes('instagram.com');
    
    if (!isTikTok && !isInstagram) {
      throw new Error('Please navigate to tiktok.com or instagram.com first');
    }
    
    // Check if we're on a saved/favorites page
    if (isTikTok) {
      if (!tab.url.includes('/favorite') && 
          !tab.url.includes('/saved') && 
          !tab.url.includes('/bookmark') &&
          !tab.url.includes('/liked')) {
        console.log('Warning: May not be on saved/favorites page. URL:', tab.url);
      }
    } else if (isInstagram) {
      if (!tab.url.includes('/saved') && 
          !tab.url.includes('/saved/')) {
        console.log('Warning: May not be on saved page. URL:', tab.url);
      }
    }

    // Show loading message
    statusEl.textContent = 'Loading all content (auto-scrolling)...';
    statusEl.className = 'status-message status-info';
    
    // First, auto-scroll to load all content
    await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: async function autoScrollToLoadAll() {
        return new Promise((resolve) => {
          const platform = window.location.href.includes('instagram.com') ? 'instagram' : 'tiktok';
          let lastHeight = 0;
          let lastUrlCount = 0;
          let scrollAttempts = 0;
          const maxAttempts = 100; // Safety limit
          let noChangeCount = 0;
          
          // Helper to count URLs on page
          function countUrls() {
            if (platform === 'instagram') {
              return document.querySelectorAll('a[href*="/p/"], a[href*="/reel/"], a[href*="/tv/"]').length;
            } else {
              return document.querySelectorAll('a[href*="/video/"]').length;
            }
          }
          
          const scrollInterval = setInterval(() => {
            // Scroll to bottom smoothly
            window.scrollTo({
              top: document.body.scrollHeight,
              behavior: 'smooth'
            });
            
            // Wait for content to load
            setTimeout(() => {
              const currentHeight = document.body.scrollHeight;
              const currentUrlCount = countUrls();
              
              // Check if both height and URL count haven't changed
              if (currentHeight === lastHeight && currentUrlCount === lastUrlCount) {
                noChangeCount++;
                // If nothing changed for 3 attempts, we're done
                if (noChangeCount >= 3) {
                  clearInterval(scrollInterval);
                  resolve({ loaded: true, attempts: scrollAttempts, urlCount: currentUrlCount });
                  return;
                }
              } else {
                noChangeCount = 0; // Reset counter if something changed
              }
              
              lastHeight = currentHeight;
              lastUrlCount = currentUrlCount;
              scrollAttempts++;
              
              // Safety check
              if (scrollAttempts >= maxAttempts) {
                clearInterval(scrollInterval);
                resolve({ loaded: true, attempts: scrollAttempts, maxReached: true, urlCount: currentUrlCount });
              }
            }, 1500); // Wait 1.5 seconds between scrolls for content to load
          }, 2000); // Scroll every 2 seconds
        });
      }
    });
    
    statusEl.textContent = 'Extracting URLs from all loaded content...';
    
    // Inject content script and extract URLs
    const results = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: function extractUrls() {
        const platform = window.location.href.includes('instagram.com') ? 'instagram' : 'tiktok';
        
        if (platform === 'instagram') {
          return extractInstagramUrls();
        } else {
          return extractTikTokUrls();
        }
        
        function extractInstagramUrls() {
          const urls = new Set();
          
          // Check if we're on a saved page
          const currentUrl = window.location.href;
          const isSavedPage = currentUrl.includes('/saved') || 
                             currentUrl.includes('/saved/') ||
                             currentUrl.includes('/saved/all-posts') ||
                             currentUrl.includes('/saved/all-posts/') ||
                             document.querySelector('a[href*="/saved"]') ||
                             document.querySelector('[aria-label*="Saved"]') ||
                             document.querySelector('[aria-label*="saved"]');
          
          // Be less strict - if we're on Instagram, try to extract anyway
          // Instagram saved page might be in collections or different structure
          if (!isSavedPage && !currentUrl.includes('instagram.com')) {
            return {
              urls: [],
              error: 'Please navigate to Instagram saved page first. Go to instagram.com/YOUR_USERNAME/saved/all-posts/ or open your profile and click "Saved" → "All Posts".'
            };
          }
          
          // Try to get current user's username to filter out own posts
          let currentUsername = null;
          try {
            // Method 1: From profile link in navigation
            const profileLink = document.querySelector('a[href^="/"][href*="/"]');
            if (profileLink) {
              const profileHref = profileLink.getAttribute('href');
              // Instagram profile URLs are like /username/ or /username
              const match = profileHref.match(/^\/([^\/]+)\/?$/);
              if (match && !match[1].includes('explore') && !match[1].includes('direct') && !match[1].includes('saved')) {
                currentUsername = match[1];
              }
            }
            
            // Method 2: From URL if on profile page
            if (!currentUsername) {
              const urlMatch = currentUrl.match(/instagram\.com\/([^\/]+)\/?$/);
              if (urlMatch && !urlMatch[1].includes('explore') && !urlMatch[1].includes('direct') && !urlMatch[1].includes('saved')) {
                currentUsername = urlMatch[1];
              }
            }
            
            // Method 3: From navigation menu
            if (!currentUsername) {
              const navLinks = document.querySelectorAll('a[href^="/"]');
              for (const link of navLinks) {
                const href = link.getAttribute('href');
                if (href && href.match(/^\/([^\/]+)\/?$/) && !href.includes('explore') && !href.includes('direct') && !href.includes('saved')) {
                  const match = href.match(/^\/([^\/]+)\/?$/);
                  if (match) {
                    currentUsername = match[1];
                    break;
                  }
                }
              }
            }
          } catch (e) {
            console.log('Could not determine current username:', e);
          }
          
          // Find all post/reel links - Instagram uses various structures
          // Try multiple selectors to catch all possible post links
          // Instagram saved page typically shows posts in a grid
          const allSelectors = [
            'a[href*="/p/"]',
            'a[href*="/reel/"]',
            'a[href*="/tv/"]',
            'article a[href*="/p/"]',
            'article a[href*="/reel/"]',
            'article a[href*="/tv/"]',
            'div[role="button"] a[href*="/p/"]',
            'div[role="button"] a[href*="/reel/"]',
            'div[role="button"] a[href*="/tv/"]',
            'a[href^="/p/"]',
            'a[href^="/reel/"]',
            'a[href^="/tv/"]',
            // Instagram saved grid specific selectors
            'main a[href*="/p/"]',
            'main a[href*="/reel/"]',
            'main a[href*="/tv/"]',
            '[role="main"] a[href*="/p/"]',
            '[role="main"] a[href*="/reel/"]',
            '[role="main"] a[href*="/tv/"]',
            // Collection grid
            'div[style*="grid"] a[href*="/p/"]',
            'div[style*="grid"] a[href*="/reel/"]'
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
          
          // Process all found links
          allLinks.forEach(link => {
            const href = link.getAttribute('href');
            if (href) {
              // Extract post/reel URL
              // Instagram URLs: /p/POST_ID/ or /reel/REEL_ID/ or /tv/REEL_ID/
              const postMatch = href.match(/\/(p|reel|tv)\/([A-Za-z0-9_-]+)/);
              if (postMatch) {
                const fullUrl = href.startsWith('http') ? href : `https://www.instagram.com${href}`;
                
                // Extract username from the link's context to filter own posts
                let postUsername = null;
                try {
                  // Try to find username in the link's parent tree
                  let parent = link.parentElement;
                  for (let i = 0; i < 10 && parent; i++) {
                    // Look for username links in parent
                    const usernameLinks = parent.querySelectorAll('a[href^="/"]');
                    for (const usernameLink of usernameLinks) {
                      const usernameHref = usernameLink.getAttribute('href');
                      if (usernameHref) {
                        const usernameMatch = usernameHref.match(/^\/([^\/]+)\/?$/);
                        if (usernameMatch) {
                          const potentialUsername = usernameMatch[1];
                          // Skip common non-username paths
                          if (!potentialUsername.includes('explore') && 
                              !potentialUsername.includes('direct') && 
                              !potentialUsername.includes('saved') &&
                              !potentialUsername.includes('accounts') &&
                              !potentialUsername.includes('reels') &&
                              !potentialUsername.includes('p') &&
                              !potentialUsername.includes('tv') &&
                              potentialUsername.length > 0) {
                            postUsername = potentialUsername;
                            break;
                          }
                        }
                      }
                    }
                    if (postUsername) break;
                    parent = parent.parentElement;
                  }
                } catch (e) {
                  console.log('Could not determine post username:', e);
                }
                
                // Filter out own posts
                if (currentUsername && postUsername && postUsername === currentUsername) {
                  return; // Skip own posts
                } else {
                  // Clean URL (remove query params and trailing slash)
                  const cleanUrl = fullUrl.split('?')[0].replace(/\/$/, '');
                  urls.add(cleanUrl);
                }
              }
            }
          });
          
          // Debug: log what we found
          console.log('Instagram extraction:', {
            isSavedPage,
            currentUsername,
            totalLinks: allLinks.size,
            uniqueUrls: urls.size,
            urls: Array.from(urls).slice(0, 5) // First 5 for debugging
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
                             currentUrl.includes('/bookmark') ||
                             document.querySelector('[data-e2e="saved-video-list"]') ||
                             document.querySelector('[data-e2e="favorite-video-list"]');
          
          if (!isSavedPage && !currentUrl.includes('/@')) {
            return {
              urls: [],
              error: 'Please navigate to your Saved/Favorites page first. Go to your profile and click "Saved" or "Favorites".'
            };
          }
          
          // Try to get current user's username to filter out own videos
          let currentUsername = null;
          try {
            // Method 1: From profile link in navigation
            const profileLink = document.querySelector('a[href^="/@"]');
            if (profileLink) {
              const profileHref = profileLink.getAttribute('href');
              const match = profileHref.match(/\/@([^\/]+)/);
              if (match) {
                currentUsername = match[1];
              }
            }
            
            // Method 2: From URL if on profile page
            if (!currentUsername) {
              const urlMatch = currentUrl.match(/\/@([^\/]+)/);
              if (urlMatch) {
                currentUsername = urlMatch[1];
              }
            }
            
            // Method 3: From user menu or profile button
            if (!currentUsername) {
              const userElements = document.querySelectorAll('[data-e2e*="user"], [class*="username"]');
              for (const el of userElements) {
                const text = el.textContent || el.getAttribute('href') || '';
                const match = text.match(/@([a-zA-Z0-9._]+)/);
                if (match) {
                  currentUsername = match[1];
                  break;
                }
              }
            }
          } catch (e) {
            console.log('Could not determine current username:', e);
          }
          
          // Find all video links in saved/favorites containers
          // Target saved video containers specifically
          const savedContainers = document.querySelectorAll(
            '[data-e2e="saved-video-list"] [href*="/video/"], ' +
            '[data-e2e="favorite-video-list"] [href*="/video/"], ' +
            '[class*="saved"] [href*="/video/"], ' +
            '[class*="favorite"] [href*="/video/"], ' +
            'a[href*="/video/"]'
          );
          
          savedContainers.forEach(link => {
            const href = link.getAttribute('href');
            if (href && href.includes('/video/')) {
              const fullUrl = href.startsWith('http') ? href : `https://www.tiktok.com${href}`;
              const match = fullUrl.match(/(https:\/\/www\.tiktok\.com\/@([^\/]+)\/video\/(\d+))/);
              
              if (match) {
                const videoUsername = match[2];
                const videoId = match[3];
                
                // Filter out videos from current user's own profile
                if (currentUsername && videoUsername === currentUsername) {
                  return; // Skip own videos
                }
                
                // Only add videos that are from other users (saved videos)
                urls.add(match[1]);
              } else {
                // Fallback: add URL but check username in path
                const urlParts = fullUrl.split('/video/');
                if (urlParts.length === 2) {
                  const beforeVideo = urlParts[0];
                  const usernameMatch = beforeVideo.match(/@([^\/]+)$/);
                  if (usernameMatch) {
                    const videoUsername = usernameMatch[1];
                    // Filter out own videos
                    if (!currentUsername || videoUsername !== currentUsername) {
                      urls.add(fullUrl.split('?')[0]);
                    }
                  } else {
                    // If we can't determine username, include it (might be saved video)
                    urls.add(fullUrl.split('?')[0]);
                  }
                }
              }
            }
          });
          
          // Also look for video containers with data attributes
          const videoContainers = document.querySelectorAll(
            '[data-e2e*="video-item"], ' +
            '[data-e2e*="saved-video"], ' +
            '[data-e2e*="favorite-video"]'
          );
          
          videoContainers.forEach(container => {
            const link = container.querySelector('a[href*="/video/"]');
            if (link) {
              const href = link.getAttribute('href') || link.href;
              if (href && href.includes('/video/')) {
                const fullUrl = href.startsWith('http') ? href : `https://www.tiktok.com${href}`;
                const match = fullUrl.match(/(https:\/\/www\.tiktok\.com\/@([^\/]+)\/video\/(\d+))/);
                
                if (match) {
                  const videoUsername = match[2];
                  // Filter out own videos
                  if (!currentUsername || videoUsername !== currentUsername) {
                    urls.add(match[1]);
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
      }
    });

    const result = results[0].result;
    
    // Handle error case
    if (result.error) {
      statusEl.textContent = `❌ ${result.error}`;
      statusEl.className = 'status-message status-error';
      extractBtn.disabled = false;
      return;
    }
    
    let urls = result.urls || [];
    const currentUsername = result.currentUsername;
    const platform = currentTab.url.includes('instagram.com') ? 'Instagram' : 'TikTok';
    
    // Extract All URLs always extracts all, regardless of selection mode
    
    if (urls.length === 0) {
      let message = `No saved ${platform === 'Instagram' ? 'posts/reels' : 'videos'} found. `;
      if (platform === 'Instagram') {
        message += `Make sure you: 1) Are on instagram.com/YOUR_USERNAME/saved/all-posts/ (e.g., instagram.com/robert.dong/saved/all-posts/), 2) Have scrolled to load posts (Instagram uses lazy loading), 3) Are viewing saved posts from others (not your own posts). `;
        if (currentUsername) {
          message += `Posts from @${currentUsername} are excluded.`;
        }
      } else {
        if (currentUsername) {
          message += `Make sure you are on your Saved page (not your own profile). Videos from @${currentUsername} are excluded.`;
        } else {
          message += `Make sure you are on the Saved page and scroll to load videos.`;
        }
      }
      statusEl.textContent = message;
      statusEl.className = 'status-message status-warning';
      extractBtn.disabled = false;
      return;
    }
    
    // Show info about filtering
    if (currentUsername) {
      console.log(`Filtered out videos from @${currentUsername}`);
    }

    // Limit to most recent 30 videos to reduce scale issues
    const MAX_VIDEOS = 30;
    const limitedUrls = urls.length > MAX_VIDEOS ? urls.slice(0, MAX_VIDEOS) : urls;
    const totalCount = urls.length;
    
    // Store URLs (limited to 30 most recent)
    await chrome.storage.local.set({ extractedUrls: limitedUrls });
    
    // Update UI
    displayUrls(limitedUrls);
    
    if (totalCount <= MAX_VIDEOS) {
      statusEl.textContent = `✅ Successfully extracted ${limitedUrls.length} ${platform === 'Instagram' ? 'post/reel' : 'video'} URL${limitedUrls.length !== 1 ? 's' : ''}`;
      statusEl.className = 'status-message status-success';
    } else {
      statusEl.textContent = `✅ Extracted ${limitedUrls.length} most recent ${platform === 'Instagram' ? 'post/reel' : 'video'} URL${limitedUrls.length !== 1 ? 's' : ''} (out of ${totalCount} total)`;
      statusEl.className = 'status-message status-success';
    }
    extractBtn.disabled = false;
    
  } catch (error) {
    statusEl.textContent = `❌ Error: ${error.message}`;
    statusEl.className = 'status-message status-error';
    extractBtn.disabled = false;
  }
}

// Note: extractTikTokUrls function is now inline in the executeScript call

// Display extracted URLs
async function displayUrls(urls) {
  const urlsSection = document.getElementById('urlsSection');
  const sendSection = document.getElementById('sendSection');
  const urlsList = document.getElementById('urlsList');
  const urlCount = document.getElementById('urlCount');
  
  urlCount.textContent = urls.length;
  urlsList.innerHTML = '';
  
  // Show all URLs with remove buttons
  urls.forEach((url, index) => {
    const urlItem = document.createElement('div');
    urlItem.className = 'url-item';
    urlItem.dataset.url = url;
    urlItem.innerHTML = `
      <span class="url-number">${index + 1}</span>
      <span class="url-text" title="${url}">${url}</span>
      <button class="url-remove-btn" data-index="${index}" title="Remove this URL">
        <span class="remove-icon">×</span>
      </button>
    `;
    urlsList.appendChild(urlItem);
  });
  
  // Add event listeners to remove buttons
  urlsList.querySelectorAll('.url-remove-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const index = parseInt(btn.dataset.index);
      await removeUrl(index);
    });
  });
  
  urlsSection.style.display = 'block';
  sendSection.style.display = 'block';
}

// Remove a single URL by index
async function removeUrl(index) {
  const result = await chrome.storage.local.get(['extractedUrls']);
  const urls = result.extractedUrls || [];
  
  if (index >= 0 && index < urls.length) {
    urls.splice(index, 1);
    await chrome.storage.local.set({ extractedUrls: urls });
    
    // Re-display URLs
    if (urls.length > 0) {
      displayUrls(urls);
    } else {
      // Hide sections if no URLs left
      document.getElementById('urlsSection').style.display = 'none';
      document.getElementById('sendSection').style.display = 'none';
    }
  }
}

// Copy URLs to clipboard
async function copyUrls() {
  const result = await chrome.storage.local.get(['extractedUrls']);
  const urls = result.extractedUrls || [];
  
  if (urls.length === 0) {
    alert('No URLs to copy');
    return;
  }
  
  const urlsText = urls.join('\n');
  await navigator.clipboard.writeText(urlsText);
  
  const copyBtn = document.getElementById('copyBtn');
  const originalText = copyBtn.innerHTML;
  copyBtn.innerHTML = '<span class="btn-icon">✅</span> Copied!';
  setTimeout(() => {
    copyBtn.innerHTML = originalText;
  }, 2000);
}

// Clear URLs
async function clearUrls() {
  await chrome.storage.local.remove(['extractedUrls']);
  document.getElementById('urlsSection').style.display = 'none';
  document.getElementById('sendSection').style.display = 'none';
  document.getElementById('extractStatus').textContent = '';
  document.getElementById('sendStatus').textContent = '';
}

// Send URLs to Trend Spotter API
async function sendToTrendSpotter() {
  const sendStatus = document.getElementById('sendStatus');
  const sendBtn = document.getElementById('sendBtn');
  
  try {
    // Check if user is authenticated
    const userId = await getUserId();
    if (!userId) {
      throw new Error('Please login first to send URLs to Trend Spotter.');
    }
    
    const result = await chrome.storage.local.get(['extractedUrls']);
    const urls = result.extractedUrls || [];
    
    if (urls.length === 0) {
      throw new Error('No URLs to send. Please extract URLs first.');
    }
    
    // Use default production API URL
    const apiUrl = 'https://app.showstop.ai/api/trend-spotter/process';
    
    sendStatus.textContent = `Sending ${urls.length} URLs to Trend Spotter...`;
    sendStatus.className = 'status-message status-info';
    sendBtn.disabled = true;
    
    // Send to API
    let response;
    let data;
    
    try {
      response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          urls: urls,
          userId: userId // Use authenticated email
        })
      });
      
      // Check if response is JSON
      const contentType = response.headers.get('content-type');
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        const text = await response.text();
        throw new Error(`Server returned non-JSON response: ${text.substring(0, 100)}`);
      }
    } catch (fetchError) {
      // Handle network errors (CORS, connection refused, etc.)
      if (fetchError.name === 'TypeError' && fetchError.message.includes('fetch')) {
        throw new Error(`Failed to connect to server. Please check your connection.`);
      }
      throw fetchError;
    }
    
    // Check for paywall error (403 status or error flag) BEFORE checking response.ok
    if (response.status === 403 || (data && (data.error === 'video_limit_exceeded' || data.requiresPayment))) {
      sendStatus.textContent = `🚫 ${data.message || 'Video limit exceeded. Please upgrade to continue.'}`;
      sendStatus.className = 'status-message status-error';
      sendBtn.disabled = false;
      
      // Remove existing payment link if any
      const existingLink = document.getElementById('paymentLink');
      if (existingLink) {
        existingLink.remove();
      }
      
      // Show payment link
      const paymentLink = document.createElement('a');
      paymentLink.id = 'paymentLink';
      paymentLink.href = 'https://app.showstop.ai/payment?reason=video_limit';
      paymentLink.target = '_blank';
      paymentLink.textContent = '👉 Upgrade Now to Continue';
      paymentLink.style.display = 'block';
      paymentLink.style.marginTop = '10px';
      paymentLink.style.padding = '8px 12px';
      paymentLink.style.backgroundColor = '#3b82f6';
      paymentLink.style.color = 'white';
      paymentLink.style.textDecoration = 'none';
      paymentLink.style.borderRadius = '6px';
      paymentLink.style.textAlign = 'center';
      paymentLink.style.fontWeight = 'bold';
      paymentLink.style.cursor = 'pointer';
      
      sendStatus.parentNode.insertBefore(paymentLink, sendStatus.nextSibling);
      return;
    }
    
    if (!response.ok) {
      throw new Error(data.error || `Server error: ${response.status} ${response.statusText}`);
    }
    
    // Default frontend URL
    const frontendUrl = 'https://app.showstop.ai/trend-spotter';
    const trendSpotterLink = document.getElementById('openTrendSpotter');
    
    if (data.jobId) {
      sendStatus.textContent = `✅ Processing started! Job ID: ${data.jobId.substring(0, 20)}... (${data.videoCount || 0} videos)`;
      sendStatus.className = 'status-message status-success';
      trendSpotterLink.href = frontendUrl;
      trendSpotterLink.style.display = 'block';
      trendSpotterLink.textContent = 'Open Trend Spotter Page (check job status)';
    } else if (data.templateId) {
      // Legacy: if template was created immediately (old API behavior)
      sendStatus.textContent = `✅ Success! Template ID: ${data.templateId}`;
      sendStatus.className = 'status-message status-success';
      trendSpotterLink.href = `${frontendUrl}?templateId=${data.templateId}`;
      trendSpotterLink.style.display = 'block';
    } else {
      sendStatus.textContent = `✅ Request sent successfully!`;
      sendStatus.className = 'status-message status-success';
      trendSpotterLink.href = frontendUrl;
      trendSpotterLink.style.display = 'block';
    }
    
    sendBtn.disabled = false;
    
  } catch (error) {
    sendStatus.textContent = `❌ Error: ${error.message}`;
    sendStatus.className = 'status-message status-error';
    sendBtn.disabled = false;
  }
}

// Load saved URLs on popup open
async function loadSavedUrls() {
  const result = await chrome.storage.local.get(['extractedUrls', 'apiUrl']);
  const urls = result.extractedUrls || [];
  let apiUrl = result.apiUrl || '';
  
  // If saved URL is localhost, clear it (production will be used as default)
  if (apiUrl && (apiUrl.includes('localhost') || apiUrl.includes('127.0.0.1'))) {
    // Clear old localhost URL from storage
    await chrome.storage.local.remove(['apiUrl']);
    apiUrl = '';
  }
  
  // Only show non-production URLs in the input field
  // If empty, production URL will be used automatically
  const apiUrlInput = document.getElementById('apiUrl');
  if (apiUrlInput) {
    if (apiUrl && !apiUrl.includes('app.showstop.ai')) {
      apiUrlInput.value = apiUrl;
    } else {
      // Leave empty - production will be used as default
      apiUrlInput.value = '';
    }
  }
  
  if (urls.length > 0) {
    displayUrls(urls);
  }
}

// Close sidebar function
function closeSidebar() {
  window.close();
}

// Event listeners
document.addEventListener('DOMContentLoaded', async () => {
  // Initialize authentication
  await initAuth();
  
  // Close button event listener
  document.getElementById('closeBtn')?.addEventListener('click', closeSidebar);
  
  // Login event listeners
  document.getElementById('sendCodeBtn')?.addEventListener('click', async () => {
    const emailInput = document.getElementById('emailInput');
    const email = emailInput?.value.trim() || '';
    const statusEl = document.getElementById('loginStatus');
    const sendCodeBtn = document.getElementById('sendCodeBtn');
    
    if (!email) {
      statusEl.textContent = '❌ Please enter your email';
      statusEl.className = 'status-message status-error';
      return;
    }
    
    sendCodeBtn.disabled = true;
    statusEl.textContent = 'Sending verification code...';
    statusEl.className = 'status-message status-info';
    
    const result = await sendVerificationCode(email);
    
    if (result.success) {
      // Store email and code sent state so popup can restore if closed
      await chrome.storage.local.set({ 
        pendingEmail: email,
        codeSent: true 
      });
      
      statusEl.textContent = `✅ Verification code sent to ${email}`;
      statusEl.className = 'status-message status-success';
      const codeSection = document.getElementById('codeSection');
      const emailInput = document.getElementById('emailInput');
      const codeInput = document.getElementById('codeInput');
      if (codeSection) codeSection.style.display = 'block';
      if (emailInput) emailInput.disabled = true; // Lock email field
      if (codeInput) codeInput.focus();
    } else {
      statusEl.textContent = `❌ ${result.error || 'Failed to send code'}`;
      statusEl.className = 'status-message status-error';
      // Clear any pending state on error
      await chrome.storage.local.remove(['pendingEmail', 'codeSent']);
    }
    
    sendCodeBtn.disabled = false;
  });
  
  document.getElementById('verifyCodeBtn')?.addEventListener('click', async () => {
    const emailInput = document.getElementById('emailInput');
    const codeInput = document.getElementById('codeInput');
    const email = emailInput?.value.trim() || '';
    const code = codeInput?.value.trim() || '';
    const statusEl = document.getElementById('loginStatus');
    const verifyBtn = document.getElementById('verifyCodeBtn');
    
    if (!email || !code) {
      statusEl.textContent = '❌ Please enter email and code';
      statusEl.className = 'status-message status-error';
      return;
    }
    
    verifyBtn.disabled = true;
    statusEl.textContent = 'Verifying code...';
    statusEl.className = 'status-message status-info';
    
    const result = await verifyCode(email, code);
    
    if (result.success) {
      // Clear pending state on successful login
      await chrome.storage.local.remove(['pendingEmail', 'codeSent']);
      
      statusEl.textContent = '✅ Login successful!';
      statusEl.className = 'status-message status-success';
      setTimeout(() => {
        showMainContent(result.user.email);
        loadSavedUrls();
      }, 1000);
    } else {
      statusEl.textContent = `❌ ${result.error || 'Invalid code'}`;
      statusEl.className = 'status-message status-error';
      // Don't clear pending state on wrong code - allow retry
    }
    
    verifyBtn.disabled = false;
  });
  
  document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    await logout();
  });
  
  // Allow Enter key to submit code
  document.getElementById('codeInput')?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      document.getElementById('verifyCodeBtn')?.click();
    }
  });
  
  document.getElementById('emailInput')?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      document.getElementById('sendCodeBtn')?.click();
    }
  });
  
  loadSavedUrls();
  
  document.getElementById('extractBtn')?.addEventListener('click', extractUrls);
  document.getElementById('selectModeBtn')?.addEventListener('click', toggleSelectMode);
  document.getElementById('extractSelectedBtn')?.addEventListener('click', async () => {
    const result = await chrome.storage.local.get(['selectedVideos']);
    const selected = result.selectedVideos || [];
    
    if (selected.length === 0) {
      const statusEl = document.getElementById('extractStatus');
      statusEl.textContent = '⚠️ No videos selected. Please select videos first.';
      statusEl.className = 'status-message status-warning';
      return;
    }
    
    // Limit to 30 videos (same as Extract All)
    const MAX_VIDEOS = 30;
    const limitedSelected = selected.length > MAX_VIDEOS ? selected.slice(0, MAX_VIDEOS) : selected;
    const totalCount = selected.length;
    
    // Use selected videos (limited to 30)
    await chrome.storage.local.set({ extractedUrls: limitedSelected });
    displayUrls(limitedSelected);
    
    const statusEl = document.getElementById('extractStatus');
    const platform = (await chrome.tabs.query({ active: true, currentWindow: true }))[0].url.includes('instagram.com') ? 'Instagram' : 'TikTok';
    
    if (totalCount <= MAX_VIDEOS) {
      statusEl.textContent = `✅ Extracted ${limitedSelected.length} selected ${platform === 'Instagram' ? 'post/reel' : 'video'}${limitedSelected.length !== 1 ? 's' : ''}`;
    } else {
      statusEl.textContent = `✅ Extracted ${limitedSelected.length} selected ${platform === 'Instagram' ? 'post/reel' : 'video'}${limitedSelected.length !== 1 ? 's' : ''} (out of ${totalCount} selected, limited to ${MAX_VIDEOS})`;
    }
    statusEl.className = 'status-message status-success';
  });
  document.getElementById('copyBtn')?.addEventListener('click', copyUrls);
  document.getElementById('clearBtn')?.addEventListener('click', clearUrls);
  document.getElementById('sendBtn')?.addEventListener('click', sendToTrendSpotter);
  
  // Open Trend Spotter link
  document.getElementById('openTrendSpotter')?.addEventListener('click', async (e) => {
    e.preventDefault();
    const link = e.target.closest('a');
    const href = link.getAttribute('href');
    if (href && href !== '#') {
      chrome.tabs.create({ url: href });
    } else {
      // Use default production URL
      const frontendUrl = 'https://app.showstop.ai/trend-spotter';
      chrome.tabs.create({ url: frontendUrl });
    }
  });
});

