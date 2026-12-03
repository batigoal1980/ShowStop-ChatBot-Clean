# Human-Mimicking Trend Discovery SOP
## Automated Trend Identification System (No CV/ML - Simple Data Collection)

This document outlines an automated trend discovery system that mimics human behavior: collecting data from the same sources humans check, using simple counting and text matching (no computer vision or complex ML), and verifying trends the same way humans do.

---

## Philosophy: Mimicking Human Behavior

**Humans identify trends by:**
1. Looking at the same sound/hashtag being used multiple times
2. Counting videos that share common elements
3. Checking if creators of different sizes are doing it
4. Reading captions to see if they follow a pattern
5. Verifying by searching and finding 5-10 versions

**Our system will:**
- Collect data from the same sources humans check
- Count videos with matching sounds/hashtags (exact matches, not similarity)
- Use simple text matching for captions (keyword detection, not embeddings)
- Verify by counting videos and checking creator sizes
- Use Gemini only for simple text analysis (reading captions, not complex pattern recognition)

**We will NOT use:**
- Computer vision for visual similarity
- ML embeddings for caption similarity
- Complex pattern recognition algorithms
- Video analysis for action detection

---

## Step 1: Data Collection (Same Sources Humans Check)

### 1.1 TikTok Creative Center Monitoring

**What Humans Do:** Check TikTok Creative Center for trending sounds, hashtags, and videos.

**What We Do:** Automatically scrape or monitor the same pages.

**Sources to Monitor:**
- **Sounds**: `https://ads.tiktok.com/business/creativecenter/inspiration/popular/music/pc/en`
- **Hashtags**: `https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/en`
- **Videos**: `https://ads.tiktok.com/business/creativecenter/inspiration/popular/pc/en`
- **Main Page**: `https://ads.tiktok.com/business/creativecenter/pc/en`

**Data to Extract:**
- Sound ID, sound name, usage count
- Hashtag name, usage count, growth rate
- Video URL, sound used, hashtags used

**Simple Thresholds (Human-Like):**
- **Volume**: Sound/hashtag used in 100+ videos in last 7 days (humans see "trending" when many people use it)
- **Growth**: Usage increased 20%+ in last 24-48 hours (humans notice when something suddenly gets popular)
- **Engagement**: Average engagement rate >3% (humans notice when videos perform well)

**Monitoring Frequency:**
- Check every 6 hours (humans might check daily, but automation can check more frequently)
- Store historical data to track growth

**Implementation Approach:**
- Web scraping (if no official API available)
- Store: sound ID, hashtag name, usage count, timestamp
- Track growth by comparing current count vs. previous count

---

### 1.1.1 Enhanced Niche & Emerging Trend Discovery

**Problem:** Creative Center's "popular" pages show mainstream trends that are already saturated. We need to find super niche and emerging trends before they hit the mainstream.

**Solution:** Focus on growth rate, lower-ranked items, and early signals rather than absolute volume.

**Enhanced Data Collection Strategy:**

1. **Deep Ranking Scraping (Beyond Top 20):**
   - **Current**: Only scrape top 10-20 items from Creative Center
   - **Enhanced**: Scrape items ranked 50-200 (lower-ranked but potentially emerging)
   - **Rationale**: Niche trends start lower in rankings but have high growth potential
   - **Implementation**: 
     - Paginate through Creative Center results (pages 2-10)
     - Store ranking position along with usage data
     - Prioritize items ranked 50-150 with high growth rates

2. **Growth Rate Over Volume (Primary Signal):**
   - **Current**: Focus on items with 100+ videos (high volume)
   - **Enhanced**: Prioritize items with 50-200% growth rate even if volume is 20-100 videos
   - **Scoring Formula for Emerging Trends:**
     ```
     Emerging Score = (Growth Rate % * 2) + (Engagement Rate % * 3) - (Current Ranking / 10)
     
     Example:
     - Growth: 150% in 24h → 300 points
     - Engagement: 8% → 24 points  
     - Ranking: 75 → -7.5 points
     Total: 316.5 (high emerging score)
     ```
   - **Threshold**: Emerging Score >200 = high priority niche trend

3. **Category-Specific Niche Searches:**
   - **Current**: Only general trending pages
   - **Enhanced**: Search within specific niche categories
   - **Niche Categories to Monitor:**
     - Fitness niches: `#pilates`, `#yogachallenge`, `#homeworkout`
     - Food niches: `#mealprep`, `#airfryerrecipes`, `#veganmeal`
     - Finance niches: `#personalfinance`, `#investingtips`, `#budgeting`
     - Beauty niches: `#skincareroutine`, `#makeuptutorial`, `#haircare`
     - Tech niches: `#productivityhacks`, `#appreview`, `#techsetup`
   - **Implementation**:
     - For each niche category, search Creative Center filtered by category
     - Look for hashtags/sounds with 20-100 videos (niche size)
     - Track growth rate within each category
     - Flag items with >50% growth in their category

4. **Micro-Creator Early Signals:**
   - **Current**: Monitor seed accounts (mostly mid/macro creators)
   - **Enhanced**: Focus on micro-creators (<10K followers) who jump on trends early
   - **Strategy**:
     - Identify micro-creators in each niche category
     - Monitor their posts for sounds/hashtags used by <5 creators
     - Track when these same sounds/hashtags appear in mid-creators (10K-100K) 2-3 days later
     - This indicates a trend moving from niche to broader audience
   - **Implementation**:
     - Build a list of 50-100 micro-creators per niche category
     - Daily monitoring of their latest 5 posts
     - Track sound/hashtag usage patterns
     - Alert when same sound/hashtag appears in 3+ micro-creators within 48h

5. **Time-Based Filtering (1-3 Day Window):**
   - **Current**: Look at trends from last 7 days
   - **Enhanced**: Prioritize trends that are 1-3 days old (very fresh)
   - **Implementation**:
     - Track first appearance timestamp for each sound/hashtag
     - Calculate "age" of trend (days since first appearance)
     - Boost score for trends aged 1-3 days with >30% growth
     - Formula: `Freshness Bonus = (4 - age_in_days) * 10` (max 30 points)

6. **Engagement Rate Over Volume (Quality Signal):**
   - **Current**: Require 100+ videos for volume threshold
   - **Enhanced**: Accept 20-100 videos if engagement rate >8%
   - **Rationale**: High engagement on lower volume = niche trend with strong potential
   - **Scoring**:
     ```
     Niche Quality Score = (Engagement Rate % * 5) - (Video Count / 10)
     
     Example:
     - 20 videos with 12% engagement → 60 - 2 = 58 points
     - 500 videos with 3% engagement → 15 - 50 = -35 points
     ```
   - **Threshold**: Niche Quality Score >40 = emerging niche trend

7. **Long-Tail Hashtag Discovery:**
   - **Current**: Focus on popular hashtags
   - **Enhanced**: Discover very specific hashtags (3+ words, niche-specific)
   - **Examples of Long-Tail Niche Hashtags**:
     - `#30daypilateschallenge`
     - `#airfryerbreakfastideas`
     - `#budgetingforbeginners2024`
     - `#skincareroutinefordryskin`
   - **Implementation**:
     - Extract all hashtags from seed account posts
     - Filter for hashtags with 3+ words
     - Track usage count and growth rate
     - Flag hashtags with 10-50 videos and >40% growth

8. **Cross-Platform Early Signals:**
   - **Current**: Monitor TikTok and Instagram separately
   - **Enhanced**: Identify trends appearing on both platforms but not mainstream yet
   - **Strategy**:
     - Track same sound/hashtag across TikTok and Instagram
     - If appears on both platforms with <100 videos each = emerging cross-platform trend
     - Boost score by 20 points for cross-platform presence
   - **Implementation**:
     - Daily comparison of TikTok and Instagram trending items
     - Match by sound ID or hashtag name (exact match)
     - Flag items present on both platforms with low volume (<100 each)

9. **Hashtag Combination Patterns:**
   - **Current**: Look at individual hashtags
   - **Enhanced**: Track specific hashtag combinations that indicate niche trends
   - **Strategy**:
     - Identify videos using 2-3 specific hashtags together
     - Example: `#pilates` + `#beginner` + `#homeworkout` = niche beginner pilates trend
     - Track combination frequency and growth
   - **Implementation**:
     - Extract all hashtag combinations from videos
     - Count frequency of each combination
     - Track growth rate of combinations
     - Flag combinations with 5-20 videos and >50% growth

**Enhanced Scoring for Niche Trends:**

```
Niche Trend Score = 
  + Growth Rate Score (max 40 points)
    - Growth 50-100% → +20 points
    - Growth 100-200% → +30 points
    - Growth >200% → +40 points
  
  + Engagement Quality Score (max 30 points)
    - Engagement 5-8% → +15 points
    - Engagement 8-12% → +25 points
    - Engagement >12% → +30 points
  
  + Freshness Bonus (max 30 points)
    - 1 day old → +30 points
    - 2 days old → +20 points
    - 3 days old → +10 points
  
  + Niche Signals (max 20 points)
    - Long-tail hashtag (3+ words) → +5 points
    - Category-specific → +5 points
    - Cross-platform presence → +10 points
    - Micro-creator early signal → +10 points
  
  + Volume Penalty (negative)
    - >500 videos → -20 points (too mainstream)
    - 100-500 videos → -10 points (getting mainstream)
    - 20-100 videos → 0 points (sweet spot)
    - <20 videos → -5 points (too early)

Total: 0-120 points

Priority Levels:
- Super Niche (90-120): High growth, high engagement, very fresh, low volume
- Emerging Niche (70-89): Good growth, good engagement, fresh, moderate volume
- Niche Candidate (50-69): Moderate signals, needs monitoring
- Exclude (<50): Doesn't meet niche criteria
```

**Implementation Priority:**
1. ✅ Implement growth rate scoring (highest impact)
2. ✅ Scrape deeper rankings (50-200 instead of top 20)
3. ✅ Add category-specific searches
4. ✅ Track micro-creator early signals
5. ✅ Implement freshness bonus
6. ✅ Cross-platform matching

---

### 1.2 TikTok Search Automation

**What Humans Do:** Search TikTok for phrases like "Tried this trend" to find videos where people are trying trends.

**What We Do:** Automatically run the same searches and collect results.

**Search Queries (Exact Human Searches):**
- `"Tried this trend"`
- `"our attempt at this trend"`
- `"we tried this trend, here's what happened"`
- `"our attempt at [TREND_NAME] trend"`
- `"We tried [TREND_NAME] trend, here's what happened"`

**Data to Extract (From Each Video):**
- Video URL
- Sound ID (exact match - humans look for same sound)
- Hashtags (exact list - humans look for common hashtags)
- Caption (full text - humans read captions)
- Creator username
- Creator follower count
- Engagement metrics (views, likes, comments, shares)
- Post date

**Simple Thresholds:**
- **Minimum Matches**: At least 5-10 videos matching the search (humans need to see multiple examples)
- **Time Window**: Videos posted within last 7 days (humans look for recent trends)
- **Creator Diversity**: Videos from at least 3 different creator sizes:
  - Micro (<10K followers)
  - Mid (10K-100K followers)
  - Macro (>100K followers)
  (Humans verify trends by seeing different sized creators do it)

**Implementation Approach:**
- Use Apify TikTok Search Actor
- For each query, fetch top 50-100 results
- Store all results with metadata
- Group results by sound ID and hashtags (simple grouping, not similarity)

---

### 1.3 Seed Account Monitoring

**What Humans Do:** Follow specific accounts that are known to jump on trends early.

**What We Do:** Automatically check these accounts' latest posts daily.

**Accounts to Monitor:**

**Fast-Follow Accounts (Jump on trends early):**
- @cadelandmia (Instagram)
- @corporate.bro (Instagram)
- @brodywellmaker (TikTok)
- @unsolicitedadvicepodcast (TikTok)
- @baddiebenito (Instagram)

**Trend Aggregation Accounts (Share trending content):**
- @specere (TikTok)
- @hellobethanyreyes (Instagram)
- @holly.crocker.fit (Instagram)
- @grace.over.chaos (Instagram)
- @thekatelynrhoades (Instagram)
- @shannonmckinstrie (Instagram)
- @amyporterfield (Instagram)
- @_socialsam_ (Instagram)
- @brynnanddanya (Instagram)

**Data to Extract (From Each Post):**
- Post URL
- Sound ID
- Hashtags
- Caption
- Engagement rate (likes + comments + shares / views)
- Post date

**Simple Thresholds (Human-Like):**
- **High Engagement**: >5% engagement rate (humans notice when posts perform well)
- **Cross-Account Signal**: Same sound/hashtag appears in 2+ seed accounts within 48 hours (humans notice when multiple trend accounts use the same thing)
- **Recency**: Post within last 3 days (humans focus on recent content)
- **Viral Alert**: Engagement rate >10% = high priority (humans pay attention to viral content)

**Monitoring Frequency:**
- Daily check for all seed accounts (humans might check daily)
- Real-time alerts for high-engagement posts (>10% engagement rate)

**Implementation Approach:**
- Use Apify Instagram/TikTok Profile Actors
- Fetch latest 20 posts from each account daily
- Store posts with metadata
- Track sound/hashtag co-occurrence (simple counting: "sound X appeared in accounts Y and Z")

---

### 1.4 Trend Aggregation Sources

**What Humans Do:** Check websites/blogs that aggregate weekly trends.

**What We Do:** Scrape or monitor these same sources.

**External Sources:**
- `https://later.com/blog/instagram-reels-trends/` (weekly updates)
- `https://www.optimiseyourmarketing.co.uk/tiktok-trending` (weekly updates)

**Data to Extract:**
- Trend name
- Trend description
- Example video URLs (if provided)
- Date published

**Simple Process:**
- Scrape weekly (or check RSS feed if available)
- Extract trend names and descriptions
- Cross-reference with our database (exact name matching)
- Flag new trends not yet in our system

**Validation:**
- For each new trend mentioned, search TikTok/Instagram
- Must find 5+ videos matching the trend description (simple count, not ML matching)

---

## Step 2: Human-Like Trend Identification

### 2.1 Simple Pattern Detection (Counting, Not ML)

**What Humans Do:** Look for videos that share 2+ core elements (same sound, same hashtags, similar captions).

**What We Do:** Count videos with matching elements (exact matches, not similarity).

**Core Elements to Check (Human-Like):**

1. **Sound Match** (Exact Match):
   - Count videos with the same sound ID
   - Threshold: 5+ videos with same sound = potential trend

2. **Hashtag Overlap** (Exact Match):
   - Count videos that share hashtags
   - Example: If 5 videos all use #inyour20s, that's a signal
   - Threshold: 3+ videos share 2+ hashtags = potential trend

3. **Caption Pattern** (Simple Text Matching):
   - Look for common phrases/words in captions
   - Example: "in your 20s" appears in multiple captions
   - Use simple keyword matching, not embeddings
   - Threshold: 3+ videos have similar caption phrases = potential trend

4. **Combination Check** (Human-Like):
   - Sound + Hashtag: Same sound AND same hashtag(s)
   - Sound + Caption: Same sound AND similar caption phrase
   - Hashtag + Caption: Same hashtag(s) AND similar caption phrase
   - Threshold: 2+ core elements shared by 5+ videos = trend candidate

**Simple Pattern Detection Algorithm:**

```
1. Group videos by sound ID
   - For each sound ID, count videos using it
   - If count >= 5, mark as potential trend

2. Group videos by hashtag combinations
   - For each unique hashtag set, count videos using it
   - If count >= 3, mark as potential trend

3. Check caption patterns (simple keyword matching)
   - Extract common phrases from captions (2-5 word phrases)
   - Count videos containing each phrase
   - If count >= 3, mark as potential trend

4. Check combinations
   - Sound + Hashtag: Count videos with same sound AND same hashtag
   - Sound + Caption: Count videos with same sound AND same caption phrase
   - Hashtag + Caption: Count videos with same hashtag AND same caption phrase
   - If any combination has 5+ videos, mark as strong trend candidate
```

**No ML/Embeddings Needed:**
- Sound matching: Exact string match (sound ID)
- Hashtag matching: Exact string match (hashtag name)
- Caption matching: Simple keyword/phrase extraction and counting

---

### 2.2 Trend Characteristics (Simple Rules, Not ML Analysis)

**What Humans Do:** Determine if something is a trend by checking if it's simple, replicable, and has a clear format.

**What We Do:** Use simple rule-based checks and basic text analysis.

**What IS a Trend (Simple Checks):**

1. **Simple & Replicable:**
   - **Check**: Caption length <100 words (simple trends have short captions)
   - **Check**: Action can be described in <20 words (use Gemini to summarize action, count words)
   - **Rule**: If action description <20 words = simple

2. **Easy to Copy:**
   - **Check**: No location tags in metadata (humans notice if trend requires specific location)
   - **Check**: No special equipment mentioned in caption (keyword search: "camera", "equipment", "setup")
   - **Rule**: No location tags AND no equipment keywords = easy to copy

3. **Simple Skits:**
   - **Check**: Caption mentions "skit" or "POV" (humans categorize these)
   - **Check**: Video duration <60 seconds (simple skits are short)
   - **Check**: Caption length <150 words (simple skits have short captions)
   - **Rule**: Skit format + short duration + short caption = simple skit

4. **Dance/Choreography:**
   - **Check**: Caption/hashtags contain "dance", "choreography", "moves"
   - **Check**: Video duration <30 seconds (dance trends are usually short)
   - **Rule**: Dance keywords + short duration = dance trend

**Simple Characteristic Detection:**

```
For each trend candidate:
1. Get sample videos (3-5 videos)
2. Extract captions, video duration, metadata
3. Apply simple rules:
   - Caption length <100 words? → Simple
   - No location tags? → Easy to copy
   - Duration <60 seconds? → Simple format
   - Contains dance keywords? → Dance trend
4. Count how many rules pass
5. If 3+ rules pass = likely a good trend
```

**What is NOT a Trend (Simple Exclusion Rules):**

1. **Loose Trends (Exclude):**
   - **Check**: Pattern appears in <5 videos OR <3 different creators
   - **Rule**: If count <5 videos OR <3 creators = exclude (not enough evidence)

2. **List Videos (Exclude):**
   - **Check**: Caption contains "top 10", "10 places", "list of", "top 5", etc.
   - **Rule**: If caption matches list pattern = exclude (not a replicable trend)

3. **POV Skits with Unique Scripts (Exclude):**
   - **Check**: Caption contains "POV" AND caption length >200 words
   - **Check**: Caption contains unique story elements (not template-based)
   - **Rule**: POV + long caption + unique story = exclude (not template-based)

4. **Elaborate Skits (Exclude):**
   - **Check**: Video duration >90 seconds (elaborate skits are longer)
   - **Check**: Caption length >200 words (elaborate skits have longer captions)
   - **Rule**: Long duration AND long caption = exclude (too complex)

5. **Story Time (Exclude):**
   - **Check**: Caption contains "story time" AND video is talking head format
   - **Check**: Caption is unique narrative (not template)
   - **Rule**: Story time + unique narrative = exclude (not replicable)

6. **Dance Trends Without Content (Conditional Exclude):**
   - **Check**: Dance trend AND caption is empty/minimal (<20 words)
   - **Check**: No narrative/story in caption
   - **Rule**: Dance only + no content = exclude (can't be adapted for brands)

**Simple Exclusion Algorithm:**

```
For each trend candidate:
1. Count videos: If <5 videos OR <3 creators → EXCLUDE
2. Check caption patterns:
   - Contains "top 10", "list of" → EXCLUDE (list format)
   - Contains "POV" AND caption >200 words → EXCLUDE (unique script)
   - Contains "story time" AND unique narrative → EXCLUDE (not template)
3. Check video characteristics:
   - Duration >90 seconds AND caption >200 words → EXCLUDE (elaborate)
   - Dance trend AND caption <20 words → EXCLUDE (no content)
4. If any exclusion rule matches → Mark as excluded
```

**No Complex ML Needed:**
- Use simple keyword matching for captions
- Use video duration and caption length (metadata, not analysis)
- Use Gemini only for simple text summarization (describe action in <20 words)

---

## Step 3: Human-Like Trend Verification

### 3.1 Multi-Version Verification (Simple Counting)

**What Humans Do:** Search for the trend and verify by finding 5-10 versions with creators of different sizes.

**What We Do:** Search using sound/hashtags and count results.

**Verification Process:**

1. **Extract Trend Elements:**
   - Sound ID (if available)
   - Hashtags (top 3 most common)
   - Caption phrase (most common phrase from captions)

2. **Search for Videos:**
   - Search by sound ID (if available)
   - Search by hashtags
   - Search by caption phrase
   - Combine results (deduplicate by video URL)

3. **Count and Categorize:**
   - Total videos found
   - Group by creator size:
     - Micro (<10K followers)
     - Mid (10K-100K followers)
     - Macro (>100K followers)
   - Check time window (all within 7-14 days)

4. **Verify:**
   - **Minimum Versions**: 5-10 videos (humans need to see multiple examples)
   - **Creator Diversity**: At least 2 different creator size categories (humans verify by seeing different sized creators)
   - **Time Window**: All videos within 7-14 days (humans look for recent trends)

**Simple Verification Algorithm:**

```
1. Get trend elements: sound ID, hashtags, caption phrase
2. Search TikTok/Instagram:
   - Search by sound ID → get videos
   - Search by hashtags → get videos
   - Search by caption phrase → get videos
3. Combine and deduplicate results
4. Count total videos
5. Group by creator size (micro/mid/macro)
6. Check time window (all within 7-14 days)
7. Verify:
   - Total >= 5 videos? ✓
   - 2+ creator size categories? ✓
   - All within 7-14 days? ✓
   → If all pass = VERIFIED
```

**No Complex Matching Needed:**
- Use exact sound ID match
- Use exact hashtag match
- Use simple text search for caption phrase (not embeddings)

---

### 3.2 Plotline Detection (Simple Text Analysis)

**What Humans Do:** Read captions and watch videos to see if there's a narrative structure (beginning, middle, end).

**What We Do:** Use Gemini to read captions and identify if there's a plotline structure.

**Simple Plotline Detection:**

1. **Extract Captions:**
   - Get captions from 3-5 sample videos
   - Send to Gemini with simple prompt

2. **Ask Gemini (Simple Prompt):**
   ```
   "Do these video captions follow a narrative structure with a beginning, middle, and end? 
   Or are they just simple statements/actions?
   
   Captions:
   [caption 1]
   [caption 2]
   [caption 3]
   
   Answer: 'yes' if they have a plotline, 'no' if they're just simple statements."
   ```

3. **Count Results:**
   - If 3+ videos have plotline structure = trend has plotline
   - If most are simple statements = no plotline

**No Complex Analysis:**
- Just ask Gemini to read and identify structure
- Count yes/no answers
- Simple majority vote

---

## Step 4: Simple Trend Scoring

### 4.1 Trend Score Calculation (Simple Math)

**What Humans Do:** Prioritize trends based on signals (Creative Center ranking, seed account mentions, engagement).

**What We Do:** Calculate a simple score based on the same signals, with enhanced focus on niche/emerging trends.

**Enhanced Scoring Formula (Mainstream + Niche):**

```
Base Score = 0

// === DISCOVERY SIGNALS (max 30 points) ===
+ Creative Center ranking (top 20)? → +10 points
+ Creative Center ranking (50-200 with high growth)? → +15 points (niche bonus)
+ Seed account mentions (1 point per account, max 20) → +X points
+ Aggregation source mention? → +10 points

// === PATTERN STRENGTH (max 30 points) ===
+ Sound match (5+ videos)? → +15 points
+ Hashtag overlap (3+ videos)? → +10 points
+ Caption pattern (3+ videos)? → +5 points

// === VERIFICATION (max 20 points) ===
+ Verified (5+ versions, 2+ creator sizes)? → +10 points
+ Creator diversity (3+ sizes)? → +10 points

// === ENGAGEMENT (max 20 points) ===
+ Average engagement rate * 2 (max 20 points)
  Example: 8% engagement = 16 points

// === NICHE/EMERGING SIGNALS (max 40 points) ===
+ Growth rate 50-100% → +15 points
+ Growth rate 100-200% → +25 points
+ Growth rate >200% → +35 points
+ Engagement >8% on <100 videos → +10 points (quality signal)
+ Freshness (1-3 days old) → +5-15 points
+ Long-tail hashtag (3+ words) → +5 points
+ Cross-platform presence → +10 points
+ Micro-creator early signal → +10 points

// === VOLUME PENALTY (negative) ===
- >500 videos → -20 points (too mainstream, exclude from niche)
- 100-500 videos → -10 points (getting mainstream)
- 20-100 videos → 0 points (sweet spot for niche)
- <20 videos → -5 points (too early)

Total: 0-140 points (can exceed 100 for super niche trends)
```

**Dual Scoring System:**

1. **Mainstream Trend Score** (0-100 points):
   - Traditional scoring for established trends
   - Focus on volume, Creative Center ranking, seed accounts
   - Good for identifying trends that are already working

2. **Niche Trend Score** (0-140 points):
   - Enhanced scoring for emerging/niche trends
   - Focus on growth rate, engagement quality, freshness
   - Penalizes high volume (mainstream saturation)
   - Good for identifying trends before they hit mainstream

**Priority Levels:**

**For Mainstream Trends:**
- **High Priority (80-100)**: Strong signals across all categories
- **Medium Priority (60-79)**: Good signals, needs verification
- **Low Priority (40-59)**: Weak signals, monitor only
- **Exclude (<40)**: Does not meet minimum thresholds

**For Niche/Emerging Trends:**
- **Super Niche (90-140)**: High growth, high engagement, very fresh, low volume
- **Emerging Niche (70-89)**: Good growth, good engagement, fresh, moderate volume
- **Niche Candidate (50-69)**: Moderate signals, needs monitoring
- **Exclude (<50)**: Doesn't meet niche criteria

**Scoring Decision Logic:**

```
IF (Niche Trend Score >= 70 AND volume < 100 videos):
  → Classify as "Niche/Emerging Trend"
  → Prioritize for early discovery
  → Alert immediately (before it hits mainstream)

ELSE IF (Mainstream Trend Score >= 80):
  → Classify as "Mainstream Trend"
  → Good for general trend discovery
  → Standard alert

ELSE IF (Mainstream Trend Score >= 60):
  → Classify as "Trend Candidate"
  → Monitor and verify
  → Low priority alert

ELSE:
  → Exclude (doesn't meet criteria)
```

**No Complex ML:**
- Simple counting and addition
- Use exact matches and counts
- No similarity scores or embeddings

---

### 4.2 Trend Alert System

**Alert Triggers (Simple Rules):**

**Mainstream Trend Alerts:**
1. **New High-Priority Trend**: Mainstream Score >=80, not in database
2. **Rapid Growth**: Trend shows >50% growth in 24 hours (compare counts)
3. **Seed Account Signal**: 3+ seed accounts post trend-related content in 48 hours (count accounts)
4. **Creative Center Ranking**: Trend appears in top 10 trending sounds/hashtags

**Niche/Emerging Trend Alerts (Higher Priority):**
1. **Super Niche Trend**: Niche Score >=90, volume <100 videos, not in database → **IMMEDIATE ALERT**
2. **High Growth Niche**: Growth rate >100% in 24h, volume 20-100 videos → **IMMEDIATE ALERT**
3. **Micro-Creator Signal**: Same sound/hashtag in 3+ micro-creators (<10K) within 48h → **EARLY ALERT**
4. **Cross-Platform Niche**: Same trend on TikTok + Instagram, <100 videos each → **IMMEDIATE ALERT**
5. **Fresh Niche Trend**: 1-2 days old, >50% growth, engagement >8% → **IMMEDIATE ALERT**
6. **Category Niche**: Category-specific trend with >50% growth in category → **ALERT**

**Alert Format:**
```json
{
  "trendId": "trend_123",
  "trendName": "In Your 20s Trend",
  "score": 85,
  "priority": "high",
  "signals": {
    "creativeCenter": true,
    "seedAccounts": 3,
    "soundMatch": true,
    "hashtagOverlap": true,
    "verified": true,
    "avgEngagement": 8.5
  },
  "evidence": {
    "videoCount": 12,
    "soundId": "sound_456",
    "hashtags": ["#inyour20s", "#genz"],
    "exampleVideos": ["url1", "url2", "url3"]
  }
}
```

---

## Step 5: Implementation Architecture

### 5.1 Database Schema

```sql
-- Trend Discovery Tracking
CREATE TABLE t_trend_discovery (
    id SERIAL PRIMARY KEY,
    trend_name VARCHAR(500),
    sound_id VARCHAR(255),
    hashtags TEXT[],
    discovery_source VARCHAR(100), -- 'creative_center', 'seed_account', 'search', 'aggregation', 'niche_category', 'micro_creator'
    discovery_timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    pattern_strength INTEGER, -- 0-100 (simple count-based score)
    trend_score INTEGER, -- 0-100 (mainstream score)
    niche_score INTEGER, -- 0-140 (niche/emerging score)
    trend_type VARCHAR(20), -- 'mainstream', 'niche', 'emerging'
    priority VARCHAR(20), -- 'high', 'medium', 'low', 'super_niche'
    verified BOOLEAN DEFAULT FALSE,
    plotline_detected BOOLEAN,
    exclusion_reason TEXT,
    status VARCHAR(50), -- 'discovered', 'verified', 'excluded', 'archived'
    -- Niche trend fields
    growth_rate_24h DECIMAL(5,2), -- % growth in 24 hours
    growth_rate_48h DECIMAL(5,2), -- % growth in 48 hours
    video_count INTEGER, -- Current video count
    engagement_rate DECIMAL(5,2), -- Average engagement rate
    freshness_days INTEGER, -- Days since first appearance
    creative_center_ranking INTEGER, -- Ranking position (NULL if not in top 200)
    is_long_tail_hashtag BOOLEAN DEFAULT FALSE, -- Hashtag has 3+ words
    is_cross_platform BOOLEAN DEFAULT FALSE, -- Appears on both TikTok and Instagram
    category VARCHAR(100), -- Niche category (fitness, food, finance, etc.)
    first_appearance_timestamp TIMESTAMP WITH TIME ZONE, -- When trend first appeared
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Trend Evidence (videos that support the trend)
CREATE TABLE t_trend_evidence (
    id SERIAL PRIMARY KEY,
    trend_id INTEGER REFERENCES t_trend_discovery(id),
    video_url TEXT,
    platform VARCHAR(50),
    creator_username VARCHAR(255),
    creator_followers INTEGER,
    creator_size VARCHAR(20), -- 'micro', 'mid', 'macro'
    sound_id VARCHAR(255),
    hashtags TEXT[],
    caption TEXT,
    engagement_rate DECIMAL(5,2),
    views INTEGER,
    likes INTEGER,
    comments INTEGER,
    shares INTEGER,
    posted_at TIMESTAMP WITH TIME ZONE,
    discovered_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Seed Account Monitoring
CREATE TABLE t_seed_account_posts (
    id SERIAL PRIMARY KEY,
    account_username VARCHAR(255),
    platform VARCHAR(50),
    post_url TEXT,
    sound_id VARCHAR(255),
    hashtags TEXT[],
    caption TEXT,
    engagement_rate DECIMAL(5,2),
    posted_at TIMESTAMP WITH TIME ZONE,
    scraped_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Creative Center Trends
CREATE TABLE t_creative_center_trends (
    id SERIAL PRIMARY KEY,
    trend_type VARCHAR(50), -- 'sound', 'hashtag', 'video'
    item_id VARCHAR(255),
    item_name VARCHAR(500),
    ranking INTEGER, -- Ranking position (1-200+)
    usage_count INTEGER, -- Current usage count
    previous_usage_count INTEGER, -- Previous scrape usage count (for growth calculation)
    growth_rate DECIMAL(5,2), -- % growth in 24h
    engagement_rate DECIMAL(5,2), -- Average engagement rate (if available)
    category VARCHAR(100), -- Category if from category-specific page
    is_long_tail BOOLEAN DEFAULT FALSE, -- Hashtag has 3+ words
    scraped_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for fast growth rate and ranking queries
CREATE INDEX idx_creative_center_growth ON t_creative_center_trends(growth_rate DESC, ranking);
CREATE INDEX idx_creative_center_ranking ON t_creative_center_trends(ranking, trend_type);
CREATE INDEX idx_creative_center_category ON t_creative_center_trends(category, growth_rate DESC);

-- Micro-Creator Monitoring (for early trend signals)
CREATE TABLE t_micro_creator_posts (
    id SERIAL PRIMARY KEY,
    creator_username VARCHAR(255),
    creator_followers INTEGER,
    platform VARCHAR(50), -- 'tiktok', 'instagram'
    category VARCHAR(100), -- Niche category
    post_url TEXT,
    sound_id VARCHAR(255),
    hashtags TEXT[],
    caption TEXT,
    engagement_rate DECIMAL(5,2),
    posted_at TIMESTAMP WITH TIME ZONE,
    scraped_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for micro-creator trend detection
CREATE INDEX idx_micro_creator_sound ON t_micro_creator_posts(sound_id, posted_at DESC);
CREATE INDEX idx_micro_creator_hashtags ON t_micro_creator_posts USING GIN(hashtags);
CREATE INDEX idx_micro_creator_category ON t_micro_creator_posts(category, posted_at DESC);
```

---

### 5.2 Data Collection Workflow

**Daily Workflow (Enhanced for Niche Discovery):**

1. **Morning (9 AM) - Mainstream + Deep Scraping:**
   - Monitor seed accounts (fetch latest posts)
   - Check Creative Center (scrape top 20 trending sounds/hashtags) - **Mainstream**
   - **NEW**: Scrape Creative Center rankings 50-200 (deep scraping) - **Niche Discovery**
   - **NEW**: Scrape category-specific pages (fitness, food, finance, beauty, tech) - **Niche Discovery**
   - Check aggregation sources (if weekly update available)
   - **NEW**: Monitor micro-creator accounts (50-100 per category) - **Early Signals**

2. **Every 6 Hours - Growth Tracking:**
   - Run TikTok searches ("Tried this trend", etc.)
   - Check Creative Center for updates (top 20)
   - **NEW**: Re-check rankings 50-200 and calculate growth rates - **Niche Growth**
   - **NEW**: Track cross-platform matching (TikTok + Instagram) - **Cross-Platform Signals**
   - **NEW**: Monitor micro-creator posts for early signals - **Early Detection**

3. **Afternoon (2 PM) - Pattern Detection:**
   - Process collected data
   - Group videos by sound/hashtag (simple grouping)
   - Identify pattern candidates (simple counting)
   - **NEW**: Calculate growth rates for all items (compare current vs. previous scrape) - **Growth Analysis**
   - **NEW**: Identify long-tail hashtags (3+ words) - **Niche Hashtags**
   - **NEW**: Track hashtag combinations - **Combination Patterns**
   - **NEW**: Calculate freshness (days since first appearance) - **Freshness Tracking**

4. **Evening (6 PM) - Scoring & Alerts:**
   - Verify trend candidates (search and count)
   - Calculate mainstream trend scores (0-100)
   - **NEW**: Calculate niche trend scores (0-140) - **Niche Scoring**
   - **NEW**: Apply volume penalties (filter mainstream saturation) - **Mainstream Filter**
   - Generate alerts for high-priority trends
   - **NEW**: Generate IMMEDIATE alerts for super niche trends (score >=90, volume <100) - **Niche Alerts**

**Niche Discovery Priority:**
- **IMMEDIATE**: Super niche trends (score >=90, volume <100, growth >100%)
- **HIGH**: Emerging niche trends (score 70-89, growth 50-100%)
- **MEDIUM**: Niche candidates (score 50-69, needs monitoring)
- **STANDARD**: Mainstream trends (score >=80, volume >100)

**No Complex Processing:**
- Simple data collection and storage
- Simple grouping and counting
- Simple rule-based checks
- Growth rate calculation (current count / previous count - 1)
- Freshness calculation (current timestamp - first appearance timestamp)

---

### 5.3 Integration with Existing Trend Spotter

**When User Submits Videos:**
1. Extract sound ID and hashtags from submitted videos
2. Check if they match any discovered trends (exact sound/hashtag match)
3. If match found, suggest the discovered trend to user
4. If no match, proceed with normal trend creation

**When User Creates Trend:**
1. Before creating new trend, check discovered trends
2. Match by: sound ID (exact), hashtags (exact match)
3. If match found, link to discovered trend instead of creating new one

**No Complex Matching:**
- Use exact string matches
- No similarity calculations
- Simple database queries

---

## Step 6: Monitoring & Metrics

### 6.1 Simple Metrics

**Track:**
- Trends discovered per day/week (count)
- Verification rate (% of discovered trends that verify)
- Average trend score (simple average)
- Time from discovery to verification (time difference)
- False positive rate (% of trends later excluded)

**Niche Trend Metrics (NEW):**
- Niche trends discovered per day/week (count)
- Average niche trend score (simple average)
- Average growth rate of niche trends (%)
- Average time from niche discovery to mainstream (days)
- Micro-creator early signal accuracy (% of signals that become trends)
- Cross-platform trend discovery rate (%)
- Category-specific trend distribution (by category)
- Long-tail hashtag discovery rate (count)

**No Complex Analytics:**
- Simple counts and percentages
- Basic time calculations
- No ML-based predictions

---

## Implementation Checklist

**Core Functionality:**
- [ ] Set up database tables for trend discovery (including niche fields)
- [ ] Implement Creative Center monitoring (web scraping) - top 20
- [ ] Implement TikTok search automation (Apify actors)
- [ ] Set up seed account monitoring (Apify profile actors)
- [ ] Implement simple pattern detection (counting, not ML)
- [ ] Build trend verification system (search and count)
- [ ] Create mainstream trend scoring algorithm (0-100)
- [ ] Set up scheduled jobs (cron)
- [ ] Build API endpoints
- [ ] Create admin dashboard for trend discovery
- [ ] Set up alert system
- [ ] Integrate with existing Trend Spotter feature
- [ ] Test with historical trend data
- [ ] Deploy and monitor

**Niche/Emerging Trend Discovery (NEW):**
- [ ] Implement deep ranking scraping (Creative Center rankings 50-200)
- [ ] Add growth rate calculation and tracking (compare current vs. previous scrape)
- [ ] Implement category-specific searches (fitness, food, finance, beauty, tech)
- [ ] Set up micro-creator monitoring (50-100 creators per category)
- [ ] Implement freshness tracking (days since first appearance)
- [ ] Add long-tail hashtag detection (3+ words)
- [ ] Implement cross-platform matching (TikTok + Instagram)
- [ ] Add hashtag combination pattern tracking
- [ ] Create niche trend scoring algorithm (0-140 points)
- [ ] Implement volume penalty system (filter mainstream saturation)
- [ ] Set up immediate alerts for super niche trends (score >=90, volume <100)
- [ ] Add engagement quality scoring (high engagement on low volume)
- [ ] Build micro-creator early signal detection
- [ ] Test niche discovery with category-specific trends

---

## Key Principles

1. **Mimic Human Behavior**: Do what humans do, just automated
2. **Simple Counting**: Count videos, count creators, count matches
3. **Exact Matches**: Use exact string matches (sound ID, hashtags), not similarity
4. **Simple Text Matching**: Use keyword matching for captions, not embeddings
5. **Rule-Based**: Use simple if/then rules, not ML models
6. **Minimal AI**: Use Gemini only for simple text analysis (summarize, read structure), not complex pattern recognition
7. **No CV/ML**: Avoid computer vision and complex ML approaches

---

## Notes

- **API Rate Limits**: Be mindful of TikTok/Instagram API rate limits. Use Apify actors to handle rate limiting.
- **Data Privacy**: Ensure compliance with platform ToS when scraping data.
- **Cost Management**: Monitor Apify/Gemini API costs. Use Gemini sparingly (only for simple text analysis).
- **False Positives**: Expect some false positives. Use exclusion criteria and manual review for high-priority trends.
- **Simplicity First**: If something requires complex ML/CV, find a simpler human-mimicking approach instead.

---

## Future Enhancements

1. **Multi-Platform Support**: Extend to YouTube Shorts, Reels, etc. (same simple approach)
2. **Trend Lifecycle Tracking**: Monitor trends from discovery to decline (simple time-based tracking)
3. **Brand Adaptation Scoring**: Simple rule-based scoring (count how many brands could adapt it)
