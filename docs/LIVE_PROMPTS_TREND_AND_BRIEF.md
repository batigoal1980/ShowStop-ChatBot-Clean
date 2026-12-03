# Live Prompts: Creating a Trend & Creating a Brief from a Trend

These are the prompts currently used in the platform. Locations in code are noted so you can find and edit them.

**March 2026:** Trend creation and brief-from-trend were updated to match the MASTER DOC schema: trend output includes `trendSummary`, `trendElements[]`, `howToUse`, top-level `sound`, and `optimizationCues.keyHashtags` as comma-separated string. DB columns added: `trend_summary`, `trend_elements` (JSONB), `how_to_use`. Run migration: `node scripts/run-add-trend-summary-migration.js`.

**January 2026:** Trend > Brief and Single Video > Brief prompts were replaced with the updated specs. The live prompts prioritize: native internet humor first, brand-relevant second; real human situations (misunderstandings, awkward moments, generational differences, etc.); brand as context not punchline; specific filmable moments; no on-the-nose brand concepts; and faithful adaptation of the trend/reference format. Full prompt text lives in `server/routes/trendSpotter.js`.

**Prompt alignment:** The live prompts in code are aligned with the MASTER DOC for (1) **Trend creation** (`scripts/process-trend-spotter-urls.js`), (2) **Trend → Brief (generate ideas)** (`POST /api/trend-spotter/generate-ideas`), and (3) **Single Video → Brief** (`POST /api/trend-spotter/generate-ideas-from-video`). Edits to those files change what’s live after deploy/restart.

**Brief template:** Generated ideas (and saved briefs) include a full `template` (text_overlay, visual.people_characters, visual.locations, visual.shots, sound with voiceover.script, sound_effects). To persist this when saving ideas to the board, run: `node scripts/run-add-brief-template-migration.js` so `t_content_board_briefs` has the `template` JSONB column.

---

## 1. Creating a Trend

Trend creation runs in **`scripts/process-trend-spotter-urls.js`** when you submit TikTok/Instagram URLs (e.g. from the Chrome extension or script). It uses two prompts in sequence.

### 1a. Per-video analysis (Gemini)

**Purpose:** Analyze each video (visual, text overlay, audio, most distinct thing).  
**Model:** Gemini  
**Where:** `scripts/process-trend-spotter-urls.js` — constant `ANALYSIS_PROMPT`

```
Your Role: You are an expert ad analyst. Your task is to provide a detailed, factual, and objective breakdown of a provided media asset (image or video).

Core Directive: Your analysis must be strictly factual and descriptive. Do not provide any interpretation, narrative, or subjective commentary. Only describe what is literally visible, audible, or written in the asset.

Crucial Rules (Non-Negotiable):

NO interpretation: Do not use words like "authentic," "engaging," "creating a sense of," or "appealing."

NO value judgments: Do not comment on quality, such as "professional lighting," "nice framing," or "effective design."

NO inferred intent: Do not assume the reason for an action, such as "he shows the product to promote durability."

NO emotion labels: Do not describe a person's mood unless they explicitly state it (e.g., "I'm so excited").

NO storytelling assumptions: Do not create a narrative, such as "he prepares to work on his truck."

Output Format: Your final output must follow these four sections exactly.

SECTION 1 — VISUAL DESCRIPTION

Provide a detailed breakdown of all visual elements.

For Videos: Describe the ad scene-by-scene, with timestamps if possible.

For Static Images: Describe the key components and layers of the image composition.

For each scene or component, describe the following in depth:

Main Subject(s): Identify the primary person, object, or focus.

For People: Describe what part of them is visible (full body, waist-up, hands), their observable demographic (age range, gender), and their clothing/accessories in detail.

For Objects: Describe the product's color, size, material, and how it is presented or used.

Action: Describe exactly what the main subject is doing (e.g., "The person is lifting a tire," "The jacket is laying flat and static").

Setting: Describe the environment, including lighting conditions (e.g., "brightly lit garage"), background objects ("red toolbox," "vintage photograph"), and any other relevant activity.

Graphics/Overlays: Identify any non-text graphic elements, such as borders, photo-in-photo effects, split screens, logos, or user interface elements (e.g., "a thin white vertical line," "a dark gray rectangular overlay").

Camera Angle & Shot Style: Describe the visual style. Include camera angle (eye-level, low-angle, top-down), shot type (close-up, medium shot, full-body shot), and movement or style (static, handheld, shaky, social-media style, studio product shot).

SECTION 2 — TEXT OVERLAY DESCRIPTION

Document all on-screen text exactly as it appears. For each distinct text element, provide the following details:

For Videos: Describe the text overlay scene-by-scene, with timestamps if possible.

For each scene or component, describe the following in depth:

Direct Transcript: Write the exact text, including capitalization, punctuation, and any emojis.

Font Description: Identify the font style (e.g., serif, sans-serif, slab-serif, script) and weight (e.g., bold, light).

Case Formatting: Specify the text case (e.g., ALL CAPS, Title Case, Sentence case).

Location on Screen: Describe its position (e.g., "centered," "lower-third," "top-left corner").

Size: Estimate its size relative to the screen (e.g., "occupies ~15% of screen height").

Color Details: List the text color, stroke (outline) color, and the color of any background shape it sits on.

Text Animation (for video): Describe how the text appears and disappears (e.g., "fades in and out," "slides in from the left"). If a static image, state "None."

SECTION 3 — AUDIO DESCRIPTION

Analyze all audible components. If the asset is a static image, state: "This is a static image and has no audio components."

For Videos: Describe the audio scene-by-scene, with timestamps if possible.

For each scene or component, describe the following in depth:

Featured Sound: Identify the primary audio (e.g., voiceover, prominent music melody).

Background Sound: Describe any ambient sound from the environment or less prominent background music.

Sound Effects: List any non-continuous noises (e.g., pops, clicks, dings, whooshes).

Voiceover Analysis:

Transcript: Provide a verbatim transcript of all spoken words.

Voice Characteristics: Describe the speaker's age range (e.g., Adult, Child), gender (Male, Female), tenor (e.g., baritone, soprano), tone (e.g., monotone, high-pitched), and pace (e.g., slow, moderate, fast).

Music Analysis:

Lyrics: State "Lyrics" or "No Lyrics."

Trending Status: Note if the sound is a known trending audio from a social media platform or if it is generic commercial/stock music.

Genre: Select all applicable genres from the following list: Pop, Rock, Hip-Hop, R&B, Electronic, Indie, Folk, Classical, Jazz, Instrumental.

SECTION 4 — MOST DISTINCT OR UNUSUAL THING ABOUT THE AD

Identify the single most memorable or unique factual element of the advertisement. This should be the primary thing you would use to describe the ad to someone so they could recognize it.

Focus on objective facts, not subjective feelings.

Examples: "A man is wearing a wig and pretending to be a female customer," "The ad shows three legs wearing three different colors of the same pants simultaneously," "The entire ad is filmed from the perspective of an object on a table," "A strong visual contrast between a modern color product and a vintage black-and-white background."
```

---

### 1b. Trend template extraction (Claude)

**Purpose:** Turn analyzed videos + Apify metadata into one trend JSON (name, hook, template, why it works, etc.).  
**Model:** Claude (`claude-opus-4-5-20251101`)  
**Where:** `scripts/process-trend-spotter-urls.js` — function `generateTrendTemplate`, variable `prompt`

The prompt is built with:

- **System instruction:** You are a professional trend analyst…
- **Input:** `VIDEO DATA:` — JSON of each video’s AI analysis (visual, textOverlay, audio, mostDistinct) and Apify metadata (creator, hashtags, caption, musicMeta, views, likes, comments, shares, postedDate).
- **Output schema:** A single JSON object with the structure below.

**Prompt text (user message):**

```
You are a professional trend analyst specializing in social media content strategy. Your task is to analyze provided video data and extract the CORE, REPLICABLE PATTERN, outputting the results as a concise JSON object.

VIDEO DATA:
Each video includes:
- AI Analysis: visual description, text overlay description, audio description, and most distinct element
- Apify Metadata: creator info (including full authorMeta), hashtags, caption, full music metadata (musicName, musicAuthor, musicOriginal, and all other music fields), engagement metrics (views, likes, comments, shares), and posted date

[JSON: formattedVideoData is injected here]

Output a JSON object matching this EXACT structure. Be concise.

{
  "name": "The most straight-forward consistent part of the trend. Example: 'Boss just started following you on social'",
  
  "hook": {
    "visual": "Brief description of the first consistent visual element/action. Example: 'Employee looking at phone'",
    "text_overlay": "Exact or templated text overlay for the hook scene. Example: 'POV: your boss just started following'",
    "sound": "Specific sound cue/VO line if consistent, otherwise leave blank (\"\")."
  },
  
  "trendType": "One of: sound | format | filter | transition",
  
  "trendAnchor": {
    "type": "Same as trendType",
    "sound": {
      "tiktok_audio_name": "Exact audio file name used in TikTok examples, if applicable.",
      "instagram_audio_name": "Exact audio file name used in Instagram examples, if applicable."
    }, // ONLY populate if trendType is 'sound'
    "filters": ["Filter names"], // ONLY populate if trendType is 'filter'
    "format": "Brief format description. Example: 'Ironic montage of exaggerated enthusiastic behavior'", // ONLY populate if trendType is 'format'
    "technique": "Brief editing technique description" // ONLY populate if trendType is 'transition'
  },
  
  "template": {
    "visual": "The repeatable consistent visual/action structure with [VARIABLES]. Example: 'Rapid cut montage of [Action]'",
    "text_overlay": "The repeatable consistent text overlay structure with [VARIABLES]. Example: 'Love [Task]' repeated with each cut",
    "sound": "The repeatable consistent sound structure/timing with [VARIABLES]. Example: 'M.I.A. Paper Planes on every visual change'"
  },
  
  "optimizationCues": {
    "suggestedCaptions": [
      "Three examples of highly successful, common caption structures or themes.",
      "Example 1: 'POV: My performance review is tomorrow'",
      "Example 2: 'Time to show the boss what a hard worker I am'"
    ],
    "keyHashtags": [
      "Top 5 most frequent, relevant hashtags actually used across the videos. EXCLUDE generic filler words (like 'and', 'the', 'your'), single-letter tags, and obvious metadata fragments. Prioritize niche/contextual tags like #workhumor, #boss, #relatable over generic ones like #fyp, #viral, unless the latter are overwhelming."
    ]
  },
  
  "whyItWorks": "Comma-separated values explaining the core appeal to the audience. Examples: 'relatable, humor, irony, curiosity'",
  
  "difficultyToCreate": {
    "score": "Number 1-5 (1=Easy, 5=Hard)",
    "requirements": ["List of resources/skills needed for production. Examples: 'External location shoot', '2 actors', 'CapCut transition skill'"]
  }
}

RULES:
1. **TrendType Priority:** SOUND → FILTER/EFFECT → TRANSITION → FORMAT (in that order). Use the element that *drives* virality.
2. **Completeness:** All top-level keys in the JSON structure MUST be present.
3. **Hook & Template Fields:** For the 'hook' and 'template' objects, only populate fields where the element is consistently a core part of the trend. **Use empty strings ("") for inconsistent fields.**
4. **Trend Anchor:** When 'trendType' is *not* the anchor type (e.g., trendType='format' but the anchor object still contains 'sound'), the corresponding field should be an empty value (e.g., 'sound': {'tiktok_audio_name': '', 'instagram_audio_name': ''}).
5. **Output:** Return ONLY valid JSON. No markdown (```json), no explanations, no commentary.
6. **Hashtags (Crucial):** 'keyHashtags' MUST be based on frequency analysis and STRICTLY adhere to the exclusion rules in the 'optimizationCues' description to ensure relevancy.

Return ONLY the JSON object, no other text.
```

---

## 2. Creating a Brief from a Trend (Generate Ideas)

**Purpose:** From one trend template + brand settings (and optional feedback), generate 5 brief ideas. Adapt the proven trend using recognizable human situations; native internet humor first, brand-relevant second.  
**Model:** Claude (`claude-opus-4-5-20251101`)  
**API:** `POST /api/trend-spotter/generate-ideas`  
**Where:** `server/routes/trendSpotter.js` — route handler builds `trendTemplate` and `prompt`

**Key guidelines in the live prompt:** Do not reinvent the trend format; start from real human situations (misunderstandings, awkward moments, generational differences, mixed signals, competition, social hierarchy, small wins, habits, etc.); use the brand as context not the punchline; avoid on-the-nose brand concepts; favor specific filmable moments; angle = 1–2 short sentences, no "this taps into" / "this works because"; adapt the trend format faithfully; keep ideas easy to produce.

**Inputs:** TREND TEMPLATE (hook, structure, visual pattern, sound guidance, text behavior, pacing), BRAND DETAILS (`brand_name`, `brand_description`, `target_audience`, `content_themes`), TREND TEMPLATE CONTENT (injected from DB), optional USER FEEDBACK.

**Output:** Exactly 5 variations as a JSON array. Each item: `angle`, `template` (visual: `people_characters`, `locations`, `shots[]`; `text_overlay`; sound: `music.track`, `voiceover.script[]`, `sound_effects[]`), `caption`, `notes`. Sound rules: always include music, voiceover, sound_effects; populate only when used. Visual rules: who appears, where, concrete ordered shots, follow original pacing. Hard constraints: only JSON array, exactly 5, relatable situations over brand messaging, short and easy to film, faithful to trend format.

**Full prompt text:** See `server/routes/trendSpotter.js` in the `POST /generate-ideas` handler (variable `prompt`).

---

## 3. Single Video > Brief creation

**Purpose:** From one reference video (no trend), generate 5 brief ideas by replicating that video's creative DNA and swapping in new, relatable situations. Used when the user clicks "Create idea" on a library video that has no trend assigned. Native internet humor first, brand-relevant second.  
**API:** `POST /api/trend-spotter/generate-ideas-from-video`  
**Where:** `server/routes/trendSpotter.js` — route builds `videoContent` from the library row (audio/visual/most distinct/text overlay/caption/hashtags) and injects it into the Single Video > Brief prompt.

**Key guidelines in the live prompt:** Do not reinvent the format; identify what must stay the same (framing, shots, pacing, gestures, speaker roles, text overlay, audio, timing) vs what changes (situation, characters, context, dialogue); start from real human situations (same list as Trend > Brief); brand as context not punchline; avoid on-the-nose concepts; filmable moments; angle instantly clear; humor grounded in reality; adapt reference video faithfully; easy to produce. Sound is multi-select by population; shot structure should closely mirror the reference video's pacing and sequence.

**Inputs:** REFERENCE VIDEO content, BRAND DETAILS, optional USER FEEDBACK.

**Output:** Same JSON shape as Trend > Brief (5 variations, `angle`, `template`, `caption`, `notes`). If the reference's sound, movement, text behavior, or shot flow is key to the format, preserve that pattern in the output.

**Full prompt text:** See `server/routes/trendSpotter.js` in the `POST /generate-ideas-from-video` handler (variable `prompt`). Response is normalized so `idea.shots` can come from `idea.template.visual.shots`.

---

## Summary

| Flow | Step | Model | File | Symbol / location |
|------|------|--------|------|-------------------|
| **Creating a trend** | 1. Per-video analysis | Gemini | `scripts/process-trend-spotter-urls.js` | `ANALYSIS_PROMPT` |
| **Creating a trend** | 2. Trend template extraction | Claude opus 4.5 | `scripts/process-trend-spotter-urls.js` | `generateTrendTemplate` → `prompt` |
| **Creating a brief from a trend** | Generate 5 ideas | Claude opus 4.5 | `server/routes/trendSpotter.js` | `POST /generate-ideas` → `trendTemplate` + `prompt` |
| **Single Video > Brief** | Generate 5 ideas from one video | Claude opus 4.5 | `server/routes/trendSpotter.js` | `POST /generate-ideas-from-video` → `videoContent` + prompt |

Editing any of these prompts in the repo will change what’s “live” after the next deploy/restart.
