#!/usr/bin/env node
/**
 * Generate Derived Patterns from Asset Analysis AI Labels - Clustered Approach
 * 
 * This script uses a hybrid supervised + unsupervised clustering approach:
 * 1. Phase 1 (Unsupervised): Cluster a sample of ads to discover common patterns
 * 2. Phase 2 (Supervised): Classify all remaining ads into the discovered taxonomy
 * 
 * This ensures all ads share a common taxonomy for hook, messaging, and concept patterns.
 */

const { Pool } = require('pg');
const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

// Database connection
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Initialize Gemini
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const ACCOUNT_ID = process.env.ACCOUNT_ID || 'act_1000000000000001';
const SAMPLE_PERCENTAGE = 0.30; // Sample 30% of ads randomly for taxonomy discovery
const SAMPLE_ITERATIONS = 4; // Do 4 iterations of 30% sampling to cover ~100% of ads
const CLASSIFY_BATCH_SIZE = 100; // Classify 100 ads together in one request
const DELAY_BETWEEN_REQUESTS = 2000; // 2 seconds between requests (higher rate limit)

/**
 * PHASE 1: Unsupervised Clustering - Discover Common Patterns
 */
const DISCOVER_PATTERNS_PROMPT = `You are an expert ad analyst. Analyze the following large sample of ads and discover common patterns through clustering.

You will receive {count} ads. For each ad, you have:
- Ad Name
- Campaign Name
- Visual Description
- Text Overlay Description  
- Audio Description
- Most Distinct Thing

TASK: Perform unsupervised clustering to discover common patterns across these ads for 3 categories. Each pattern should be DETAILED and ACTIONABLE.

1. HOOK PATTERNS: How ads hook attention in the first 3 seconds
   - Cluster ads with similar hook strategies together
   - Create 8-15 distinct hook patterns
   - Each pattern should be a DETAILED, ACTIONABLE description (not just a label)
   - Format: "Pattern Name: Detailed description of how to execute this hook, what visual/audio/text elements to use, and why it works"
   - Examples: 
     * "Question Hook: Open with a relatable question that creates curiosity ('Tired of patchy beards?'). Use direct eye contact, problem-focused visuals, and pause after question for impact."
     * "Transformation Reveal: Show dramatic before/after in first 3 seconds. Start with problem state (unstyled/unkempt), then reveal solution (polished result). Use quick cuts, upbeat music, and text overlay showing time elapsed."
     * "Product Close-up: Start with extreme close-up of product or result. Use shallow depth of field, premium lighting, slow zoom out. Audio: subtle product sounds or aspirational music."

2. MESSAGING PATTERNS: Core messaging strategies
   - Cluster ads with similar messaging approaches together
   - Create 8-15 distinct messaging patterns
   - Each pattern should be a DETAILED, ACTIONABLE description
   - Format: "Pattern Name: Detailed description of messaging framework, key phrases to use, emotional triggers, and proof points to include"
   - Examples:
     * "Value Proposition: Lead with specific benefit ('Grow a fuller beard in 30 days'). Include: problem statement, unique solution, quantifiable results, risk reversal. Use confident, direct language."
     * "Social Proof: Emphasize community and validation. Include: customer count ('100K+ men trust us'), star ratings, testimonials, expert endorsements. Use inclusive language ('Join thousands') and trust badges."
     * "Problem-Solution: Frame pain point first ('Patchy beard holding you back?'), then present solution as transformation. Use emotional language, contrast before/after states, emphasize relief."

3. CONCEPT PATTERNS: Overall creative concepts
   - Cluster ads with similar creative concepts together
   - Create 8-15 distinct concept patterns
   - Each pattern should be a DETAILED, ACTIONABLE description
   - Format: "Pattern Name: Detailed description of visual style, narrative structure, pacing, key scenes, and production approach"
   - Examples:
     * "Before/After Transformation: Side-by-side or sequential comparison showing dramatic change. Visual: split screen or time-lapse. Structure: problem → journey → result. Pacing: quick cuts in problem, slower reveal of solution. Include: time markers, progress indicators."
     * "Product Demo: Show product in action with real usage. Visual: hands-on demonstration, close-ups of application, results. Structure: setup → use → outcome. Pacing: methodical, educational. Include: step-by-step text overlays, product features highlighted."
     * "UGC Lifestyle: Authentic user-generated content showing product in daily life. Visual: natural lighting, casual settings, real people. Structure: day-in-the-life narrative. Pacing: relaxed, relatable. Include: user testimonials, real scenarios, aspirational but achievable moments."

CRITICAL REQUIREMENTS:
- Create a COMMON TAXONOMY that can be applied to ALL ads
- Each pattern must be DETAILED and ACTIONABLE (not just a label)
- Patterns should be mutually exclusive and collectively exhaustive
- Aim for 8-15 patterns per category
- Each pattern description should be 1-3 sentences explaining HOW to execute it
- Patterns should be specific enough to guide creative production

Return your response as a JSON object with this EXACT structure:
{
  "hook_patterns": [
    {
      "name": "Pattern Name",
      "description": "Detailed, actionable description of how to execute this pattern"
    },
    ...
  ],
  "messaging_patterns": [
    {
      "name": "Pattern Name",
      "description": "Detailed, actionable description of messaging framework and execution"
    },
    ...
  ],
  "concept_patterns": [
    {
      "name": "Pattern Name",
      "description": "Detailed, actionable description of visual style and production approach"
    },
    ...
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Use EXACTLY this format: "name": "Pattern Name" and "description": "Description text"
- NEVER use "name:** or "description:** - always use colon-space-quote like ": "
- All strings MUST be properly escaped (use backslash-quote for quotes inside strings like \\")
- No unescaped newlines in string values - descriptions must be on a single line
- Ensure all JSON is valid and can be parsed by JSON.parse()
- Return ONLY the JSON object - no markdown code blocks, no explanation, no additional text
- The entire response must be valid JSON that can be parsed directly

EXAMPLE OUTPUT FORMAT (follow this structure EXACTLY - this is valid JSON):

{
  "hook_patterns": [
    {
      "name": "Question Hook",
      "description": "Open with a relatable question that creates curiosity. Use direct eye contact, problem-focused visuals, and pause after question for impact."
    },
    {
      "name": "Transformation Reveal",
      "description": "Show dramatic before/after in first 3 seconds. Start with problem state, then reveal solution. Use quick cuts, upbeat music, and text overlay showing time elapsed."
    }
  ],
  "messaging_patterns": [
    {
      "name": "Value Proposition",
      "description": "Lead with specific benefit like Grow a fuller beard in 30 days. Include problem statement, unique solution, quantifiable results, and risk reversal. Use confident, direct language."
    },
    {
      "name": "Social Proof",
      "description": "Emphasize community and validation. Include customer count like 100K plus men trust us, star ratings, testimonials, expert endorsements. Use inclusive language and trust badges."
    }
  ],
  "concept_patterns": [
    {
      "name": "Before/After Transformation",
      "description": "Side-by-side or sequential comparison showing dramatic change. Visual: split screen or time-lapse. Structure: problem to journey to result. Pacing: quick cuts in problem, slower reveal of solution. Include time markers and progress indicators."
    },
    {
      "name": "Product Demo",
      "description": "Show product in action with real usage. Visual: hands-on demonstration, close-ups of application, results. Structure: setup to use to outcome. Pacing: methodical, educational. Include step-by-step text overlays and product features highlighted."
    }
  ]
}

CRITICAL RULES TO FOLLOW:
1. Every pattern object MUST have BOTH name and description fields - never leave one empty
2. All description values MUST be complete strings - never write just description without a value
3. All strings must be on a SINGLE line - no line breaks inside description values
4. If you need to include quotes in descriptions, escape them as backslash-quote
5. Return ONLY the JSON object - no text before or after it
6. Do NOT include markdown code blocks
7. Do NOT include any explanatory text outside the JSON
8. Make sure every opening brace has a matching closing brace
9. Make sure every opening bracket has a matching closing bracket
10. Every object in arrays must be separated by commas, except the last one

WRONG EXAMPLES (DO NOT DO THIS):
- Missing description value: just "description" without a value (this is invalid)
- Newline in string: description with line breaks inside (this breaks JSON)
- Text outside JSON: Any text before or after the JSON object
- Markdown blocks: Wrapping JSON in code blocks

CORRECT EXAMPLES (DO THIS):
- Complete description: "description": "Complete description text on one line"
- All text inside the JSON object only
- Valid JSON that can be parsed directly by JSON.parse()`;

/**
 * PHASE 2: Supervised Classification - Classify Multiple Ads into Taxonomy
 */
const CLASSIFY_ADS_PROMPT = `You are an expert ad analyst. Classify the following batch of ads into the provided taxonomy.

AVAILABLE PATTERNS:

Hook Patterns:
{hook_patterns}

Messaging Patterns:
{messaging_patterns}

Concept Patterns:
{concept_patterns}

TASK: Classify each ad by selecting ONE pattern from each category that best matches the ad.

CRITICAL REQUIREMENTS:
- You MUST select from the provided taxonomy (no new patterns)
- Select the BEST matching pattern for each category for each ad
- If no pattern fits well for a specific ad, use "Other" (but try to avoid this)
- Return exact pattern names as provided (case-sensitive)
- Classify ALL {count} ads in the batch

Return your response as a JSON object with this EXACT structure:
{
  "classifications": [
    {
      "ad_index": 1,
      "hook_pattern": "Exact Pattern Name from Hook Patterns",
      "messaging_pattern": "Exact Pattern Name from Messaging Patterns",
      "concept_pattern": "Exact Pattern Name from Concept Patterns"
    },
    {
      "ad_index": 2,
      "hook_pattern": "Exact Pattern Name from Hook Patterns",
      "messaging_pattern": "Exact Pattern Name from Messaging Patterns",
      "concept_pattern": "Exact Pattern Name from Concept Patterns"
    },
    ...
  ]
}

Return ONLY the JSON object - no markdown, no explanation, no additional text.`;

/**
 * Get assets that need pattern analysis
 */
async function getAssetsNeedingAnalysis() {
  const query = `
    SELECT 
      id,
      account_id,
      raw_ad_id,
      ad_name,
      campaign_name,
      asset_id,
      asset_url,
      visual_description,
      text_overlay_description,
      audio_description,
      most_distinct_thing,
      hook_pattern,
      messaging_pattern,
      concept_pattern
    FROM t_asset_analysis
    WHERE account_id = $1
      AND visual_description IS NOT NULL
      AND visual_description != ''
      AND (hook_pattern IS NULL OR messaging_pattern IS NULL OR concept_pattern IS NULL)
    ORDER BY created_at DESC
    LIMIT 1000
  `;

  const result = await pool.query(query, [ACCOUNT_ID]);
  return result.rows;
}

/**
 * Format ad data for LLM
 */
function formatAdForLLM(ad, index) {
  return `
Ad ${index + 1}:
- Ad Name: ${ad.ad_name || 'Unknown'}
- Campaign Name: ${ad.campaign_name || 'Unknown'}
- Visual Description: ${ad.visual_description || 'Not available'}
- Text Overlay Description: ${ad.text_overlay_description || 'Not available'}
- Audio Description: ${ad.audio_description || 'Not available'}
- Most Distinct Thing: ${ad.most_distinct_thing || 'Not available'}
---`;
}

/**
 * Randomly sample ads
 */
function randomSample(ads, percentage) {
  const sampleSize = Math.max(1, Math.floor(ads.length * percentage));
  const shuffled = [...ads].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, sampleSize);
}

/**
 * Attempt to repair malformed JSON
 */
function repairJSON(jsonString) {
  try {
    // First, try to extract the JSON object
    const startIdx = jsonString.indexOf('{');
    const lastBraceIdx = jsonString.lastIndexOf('}');
    
    if (startIdx === -1 || lastBraceIdx === -1 || lastBraceIdx <= startIdx) {
      return null;
    }
    
    let jsonStr = jsonString.substring(startIdx, lastBraceIdx + 1);
    
    // Try parsing first - if it works, return as-is (no repair needed)
    try {
      JSON.parse(jsonStr);
      return jsonStr; // Already valid JSON
    } catch (e) {
      // Need to repair - continue with repair logic
    }
    
    // Fix common issues:
    // 1. Fix "description:**" -> "description": "
    jsonStr = jsonStr.replace(/"description:\*\*/g, '"description": "');
    jsonStr = jsonStr.replace(/"description:\*/g, '"description": "');
    
    // 2. Fix "name:**" -> "name": "
    jsonStr = jsonStr.replace(/"name:\*\*/g, '"name": "');
    jsonStr = jsonStr.replace(/"name:\*/g, '"name": "');
    
    // 3. Fix any other property:** patterns
    jsonStr = jsonStr.replace(/"(\w+):\*\*/g, '"$1": "');
    jsonStr = jsonStr.replace(/"(\w+):\*/g, '"$1": "');
    
    // 4. Fix raw text that should be inside a description field
    // Pattern: }, followed by text (not starting with quote, brace, or bracket), followed by },
    // This happens when LLM forgets to include the opening { and name/description properties
    jsonStr = jsonStr.replace(/},\s*\n([A-Z][^"{\[\n}]+?)\s*\n\s*},/g, (match, rawText) => {
      // This raw text should be wrapped in a complete JSON object
      const cleaned = rawText.trim();
      if (cleaned.length > 10 && !cleaned.startsWith('"') && !cleaned.startsWith('{') && !cleaned.startsWith('[') && !cleaned.includes('"name"') && !cleaned.includes('"description"')) {
        const escaped = cleaned
          .replace(/\\/g, '\\\\')
          .replace(/"/g, '\\"')
          .replace(/\n/g, '\\n')
          .replace(/\r/g, '\\r')
          .replace(/\t/g, '\\t')
          .replace(/[\x00-\x1F\x7F-\x9F]/g, (c) => {
            const code = c.charCodeAt(0);
            return '\\u' + ('0000' + code.toString(16)).slice(-4);
          });
        // Extract a name from the first few words (capitalize first letter of each word)
        const nameWords = cleaned.split(/\s+/).slice(0, 4).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
        return `},\n    {\n      "name": "${nameWords}",\n      "description": "${escaped}"\n    },`;
      }
      return match;
    });
    
    // 4b. Also handle case where there's raw text after a closing brace but before the next opening brace
    // Pattern: }\nText here\n    {
    jsonStr = jsonStr.replace(/}\s*\n([A-Z][^"{\[\n}]+?)\s*\n\s*{/g, (match, rawText) => {
      const cleaned = rawText.trim();
      if (cleaned.length > 10 && !cleaned.startsWith('"') && !cleaned.startsWith('{') && !cleaned.startsWith('[')) {
        const escaped = cleaned
          .replace(/\\/g, '\\\\')
          .replace(/"/g, '\\"')
          .replace(/\n/g, '\\n')
          .replace(/\r/g, '\\r')
          .replace(/\t/g, '\\t')
          .replace(/[\x00-\x1F\x7F-\x9F]/g, (c) => {
            const code = c.charCodeAt(0);
            return '\\u' + ('0000' + code.toString(16)).slice(-4);
          });
        const nameWords = cleaned.split(/\s+/).slice(0, 4).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
        return `},\n    {\n      "name": "${nameWords}",\n      "description": "${escaped}"\n    },\n    {`;
      }
      return match;
    });
    
    // 5. Fix unclosed multiline strings - find patterns like:
    //    "description": "text without closing quote
    //    },
    //    and properly close them (use [\s\S] to match across newlines)
    jsonStr = jsonStr.replace(/("(?:name|description)":\s*")([\s\S]*?)\n(\s+)([,}])/g, (match, prefix, content, indent, endChar) => {
      // Check if this content already has a closing quote (then it's not unclosed)
      if (content.includes('"') && !content.match(/[^\\]"/)) {
        // Has a quote but it's escaped, so it's still unclosed
      } else if (content.endsWith('"')) {
        // Already closed, don't modify
        return match;
      }
      
      // Escape the content and close the string properly
      const escaped = content
        .trim()
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')
        .replace(/\t/g, '\\t')
        .replace(/[\x00-\x1F\x7F-\x9F]/g, (c) => {
          const code = c.charCodeAt(0);
          return '\\u' + ('0000' + code.toString(16)).slice(-4);
        });
      return prefix + escaped + '"' + '\n' + indent + endChar;
    });
    
    // 6. Fix unescaped quotes inside string values
    // Use a state machine to properly track string boundaries
    let result = '';
    let inString = false;
    let escapeNext = false;
    let stringStart = -1;
    
    for (let i = 0; i < jsonStr.length; i++) {
      const char = jsonStr[i];
      
      if (escapeNext) {
        result += char;
        escapeNext = false;
        continue;
      }
      
      if (char === '\\') {
        result += char;
        escapeNext = true;
        continue;
      }
      
      if (char === '"') {
        if (!inString) {
          // Opening quote - start of a string
          inString = true;
          stringStart = i;
          result += char;
        } else {
          // Potential closing quote - check if it's really closing
          // Look ahead to see what comes after whitespace
          let j = i + 1;
          while (j < jsonStr.length && /\s/.test(jsonStr[j])) j++;
          
          // If followed by ':', ',', '}', ']', or end of string, it's a closing quote
          if (j >= jsonStr.length || jsonStr[j] === ':' || jsonStr[j] === ',' || jsonStr[j] === '}' || jsonStr[j] === ']') {
            inString = false;
            result += char;
          } else {
            // This quote is inside the string value - escape it
            result += '\\"';
          }
        }
      } else if (inString) {
        // We're inside a string value
        if (char === '\n') {
          result += '\\n';
        } else if (char === '\r') {
          result += '\\r';
        } else if (char === '\t') {
          result += '\\t';
        } else if (char.charCodeAt(0) >= 0x00 && char.charCodeAt(0) <= 0x1F) {
          // Control character
          const code = char.charCodeAt(0);
          result += '\\u' + ('0000' + code.toString(16)).slice(-4);
        } else {
          result += char;
        }
      } else {
        result += char;
      }
    }
    
    jsonStr = result;
    
    // 6. Remove markdown code blocks if still present
    jsonStr = jsonStr.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    
    return jsonStr;
  } catch (error) {
    return null;
  }
}

/**
 * Phase 1: Discover common patterns from a random sample (all in one request)
 * Can optionally build upon existing patterns
 */
async function discoverPatternTaxonomy(sampleAds, existingTaxonomy = null) {
  try {
    console.log(`\n🔍 Phase 1: Discovering pattern taxonomy from ${sampleAds.length} randomly sampled ads...`);
    console.log(`  📊 Sample represents ${((sampleAds.length / 1000) * 100).toFixed(1)}% of total ads`);
    if (existingTaxonomy) {
      console.log(`  🔄 Building upon existing taxonomy with ${existingTaxonomy.hook_patterns.length} hook, ${existingTaxonomy.messaging_patterns.length} messaging, ${existingTaxonomy.concept_patterns.length} concept patterns`);
    }
    
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });

    // Format all sample ads (Gemini can handle 1M tokens, so we can send all at once)
    const adsText = sampleAds.map((ad, i) => formatAdForLLM(ad, i)).join('\n\n');

    // Build prompt - include existing patterns if provided
    let prompt = DISCOVER_PATTERNS_PROMPT.replace('{count}', sampleAds.length);
    
    if (existingTaxonomy) {
      const formatPattern = (p) => {
        if (typeof p === 'string') return p;
        return `${p.name}: ${p.description}`;
      };
      
      const existingHookText = existingTaxonomy.hook_patterns.map((p, i) => `${i + 1}. ${formatPattern(p)}`).join('\n');
      const existingMessagingText = existingTaxonomy.messaging_patterns.map((p, i) => `${i + 1}. ${formatPattern(p)}`).join('\n');
      const existingConceptText = existingTaxonomy.concept_patterns.map((p, i) => `${i + 1}. ${formatPattern(p)}`).join('\n');
      
      prompt += `\n\nEXISTING PATTERNS (build upon these, refine, merge similar ones, or add new ones if needed):\n\n`;
      prompt += `Existing Hook Patterns:\n${existingHookText}\n\n`;
      prompt += `Existing Messaging Patterns:\n${existingMessagingText}\n\n`;
      prompt += `Existing Concept Patterns:\n${existingConceptText}\n\n`;
      prompt += `IMPORTANT: Review the existing patterns above. For the new sample ads, you can:\n`;
      prompt += `- Keep existing patterns that still apply\n`;
      prompt += `- Refine/update existing patterns based on new data\n`;
      prompt += `- Merge similar patterns if they're redundant\n`;
      prompt += `- Add new patterns if the new sample reveals patterns not covered\n`;
      prompt += `- Remove patterns that don't appear in the combined dataset\n`;
      prompt += `Aim for 8-15 patterns per category in the final taxonomy.\n`;
    }
    
    prompt += '\n\nADS TO ANALYZE:\n\n' + adsText;

    console.log(`  🤖 Sending all ${sampleAds.length} sample ads in ONE request to LLM for pattern discovery...`);
    console.log(`  📝 Estimated tokens: ~${Math.floor(prompt.length / 4)} (well under 1M limit)`);

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text();

    // Parse JSON response with robust error handling
    let taxonomy;
    
    // Helper function to extract first complete JSON object
    const extractFirstJSON = (text) => {
      // Remove markdown code blocks
      let cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      
      // Find the first { and count braces to find matching }
      const firstBrace = cleaned.indexOf('{');
      if (firstBrace === -1) return null;
      
      let braceCount = 0;
      let endPos = firstBrace;
      let inString = false;
      let escapeNext = false;
      
      for (let i = firstBrace; i < cleaned.length; i++) {
        const char = cleaned[i];
        
        if (escapeNext) {
          escapeNext = false;
          continue;
        }
        
        if (char === '\\') {
          escapeNext = true;
          continue;
        }
        
        if (char === '"' && !escapeNext) {
          inString = !inString;
          continue;
        }
        
        if (!inString) {
          if (char === '{') braceCount++;
          if (char === '}') {
            braceCount--;
            if (braceCount === 0) {
              endPos = i;
              break;
            }
          }
        }
      }
      
      if (braceCount === 0 && endPos > firstBrace) {
        return cleaned.substring(firstBrace, endPos + 1);
      }
      return null;
    };
    
    try {
      // Try to extract first complete JSON object
      let cleanedText = extractFirstJSON(text);
      
      if (!cleanedText) {
        throw new Error('Could not extract JSON object');
      }
      
      // Try parsing directly first
      taxonomy = JSON.parse(cleanedText);
    } catch (parseError) {
      console.error(`  ⚠️  Failed to parse JSON response. Error: ${parseError.message}`);
      console.error(`  📝 Response preview (first 500 chars):`, text.substring(0, 500));
      
      // Try to extract and fix JSON more carefully
      try {
        // Extract first complete JSON object
        let jsonStr = extractFirstJSON(text);
        
        if (!jsonStr) {
          throw new Error('Could not extract JSON object');
        }
        
        // Try parsing as-is first
        try {
          taxonomy = JSON.parse(jsonStr);
        } catch (directParseError) {
          // If direct parse fails, try repair
          console.log(`  🔧 Attempting JSON repair...`);
          const repaired = repairJSON(jsonStr);
          if (repaired) {
            try {
              taxonomy = JSON.parse(repaired);
              console.log(`  ✅ Successfully parsed after JSON repair`);
            } catch (repairParseError) {
              console.error(`  ❌ JSON repair produced invalid JSON:`, repairParseError.message);
              // Try one more time with the original text (in case repair broke something)
              const repairedFromOriginal = repairJSON(text);
              if (repairedFromOriginal) {
                const firstJSON = extractFirstJSON(repairedFromOriginal);
                if (firstJSON) {
                  try {
                    taxonomy = JSON.parse(firstJSON);
                    console.log(`  ✅ Successfully parsed after repairing original text`);
                  } catch (finalError) {
                    throw directParseError; // Throw original error
                  }
                } else {
                  throw directParseError;
                }
              } else {
                throw directParseError;
              }
            }
          } else {
            throw directParseError;
          }
        }
      } catch (secondError) {
        console.error(`  ❌ Second parse attempt also failed:`, secondError.message);
        
        // Try to repair JSON
        const repaired = repairJSON(text);
        if (repaired) {
          try {
            taxonomy = JSON.parse(repaired);
            console.log(`  ✅ Successfully parsed after JSON repair`);
          } catch (repairError) {
            console.error(`  ❌ JSON repair also failed:`, repairError.message);
            console.error(`  📝 Attempting to parse repaired JSON at error position...`);
            // Try to find and fix the specific error position
            const errorPos = parseInt(repairError.message.match(/position (\d+)/)?.[1] || '0');
            if (errorPos > 0) {
              console.error(`  📍 Error at position ${errorPos}:`, repaired.substring(Math.max(0, errorPos - 50), errorPos + 50));
            }
          }
        } else {
          console.error(`  ❌ Could not repair JSON`);
        }
        
        if (!taxonomy) {
          // Save the response for debugging
          const fs = require('fs');
          const path = require('path');
          const debugPath = path.join(__dirname, 'debug-taxonomy-response.txt');
          fs.writeFileSync(debugPath, text);
          console.error(`  📝 Full response length: ${text.length} characters`);
          console.error(`  💾 Full response saved to: ${debugPath}`);
          
          throw new Error(`Failed to parse JSON response after multiple attempts. Response saved to ${debugPath}`);
        }
      }
    }

    // Validate taxonomy
    if (!taxonomy.hook_patterns || !taxonomy.messaging_patterns || !taxonomy.concept_patterns) {
      throw new Error('Missing required taxonomy fields');
    }

    // Normalize taxonomy to ensure consistent format (name + description)
    const normalizePatterns = (patterns) => {
      return patterns.map(p => {
        if (typeof p === 'string') {
          return { name: p, description: p };
        }
        return { name: p.name, description: p.description || p.name };
      });
    };

    taxonomy.hook_patterns = normalizePatterns(taxonomy.hook_patterns);
    taxonomy.messaging_patterns = normalizePatterns(taxonomy.messaging_patterns);
    taxonomy.concept_patterns = normalizePatterns(taxonomy.concept_patterns);

    console.log(`  ✅ Discovered taxonomy:`);
    console.log(`     Hook Patterns: ${taxonomy.hook_patterns.length} patterns`);
    console.log(`     Messaging Patterns: ${taxonomy.messaging_patterns.length} patterns`);
    console.log(`     Concept Patterns: ${taxonomy.concept_patterns.length} patterns`);

    return taxonomy;

  } catch (error) {
    console.error(`  ❌ Error discovering taxonomy:`, error.message);
    throw error;
  }
}

/**
 * Phase 2: Classify ads into the discovered taxonomy
 */
async function classifyAdsIntoPatterns(ads, taxonomy) {
  try {
    console.log(`\n📋 Phase 2: Classifying ${ads.length} ads into discovered taxonomy...`);

    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash-lite" });

    // Format taxonomy for prompt (handle both string and object formats)
    const formatPattern = (p) => {
      if (typeof p === 'string') return p;
      return `${p.name}: ${p.description}`;
    };
    
    const hookPatternsText = taxonomy.hook_patterns.map((p, i) => `${i + 1}. ${formatPattern(p)}`).join('\n');
    const messagingPatternsText = taxonomy.messaging_patterns.map((p, i) => `${i + 1}. ${formatPattern(p)}`).join('\n');
    const conceptPatternsText = taxonomy.concept_patterns.map((p, i) => `${i + 1}. ${formatPattern(p)}`).join('\n');

    let classifiedCount = 0;
    let errorCount = 0;

    // Process ads in batches (100 ads per batch in one LLM request)
    for (let i = 0; i < ads.length; i += CLASSIFY_BATCH_SIZE) {
      const batch = ads.slice(i, i + CLASSIFY_BATCH_SIZE);
      console.log(`\n  📦 Classifying batch ${Math.floor(i / CLASSIFY_BATCH_SIZE) + 1}/${Math.ceil(ads.length / CLASSIFY_BATCH_SIZE)} (${batch.length} ads in one request)`);

      let batchRetries = 0;
      const maxBatchRetries = 2;
      let batchSuccess = false;

      while (!batchSuccess && batchRetries <= maxBatchRetries) {
        try {
          // Classify entire batch in one LLM request
          const classifications = await classifyBatchOfAds(batch, taxonomy, hookPatternsText, messagingPatternsText, conceptPatternsText, model);
          
          // Update each ad with its classification
          for (let j = 0; j < batch.length; j++) {
            const ad = batch[j];
            const classification = classifications[j];
            
            if (classification && classification.hook_pattern && classification.messaging_pattern && classification.concept_pattern) {
              await updateAssetPatterns(ad.asset_id, ad.account_id, {
                hook_pattern: classification.hook_pattern,
                messaging_pattern: classification.messaging_pattern,
                concept_pattern: classification.concept_pattern
              }, ad.asset_url);
              classifiedCount++;
            } else {
              // Fallback to "Other" if classification missing or invalid
              await updateAssetPatterns(ad.asset_id, ad.account_id, {
                hook_pattern: 'Other',
                messaging_pattern: 'Other',
                concept_pattern: 'Other'
              }, ad.asset_url);
              errorCount++;
            }
          }
          
          console.log(`  ✅ Classified batch ${Math.floor(i / CLASSIFY_BATCH_SIZE) + 1} (${classifiedCount}/${ads.length} total ads...)`);
          batchSuccess = true;
          
        } catch (error) {
          batchRetries++;
          if (batchRetries > maxBatchRetries) {
            // Final retry failed, mark all as "Other"
            errorCount += batch.length;
            console.error(`  ❌ Error classifying batch after ${maxBatchRetries} retries:`, error.message);
            for (const ad of batch) {
              await updateAssetPatterns(ad.asset_id, ad.account_id, {
                hook_pattern: 'Other',
                messaging_pattern: 'Other',
                concept_pattern: 'Other'
              }, ad.asset_url);
            }
          } else {
            // Wait before retry
            const waitTime = 3000 * batchRetries; // 3s, 6s
            console.warn(`  ⚠️  Error classifying batch (attempt ${batchRetries}/${maxBatchRetries}), retrying in ${waitTime/1000}s...`);
            await new Promise(resolve => setTimeout(resolve, waitTime));
          }
        }
      }

      // Delay between batches
      if (i + CLASSIFY_BATCH_SIZE < ads.length) {
        console.log(`  ⏳ Waiting ${DELAY_BETWEEN_REQUESTS / 1000}s before next batch...`);
        await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_REQUESTS));
      }
    }

    console.log(`\n  ✨ Classification complete!`);
    console.log(`     ✅ Successfully classified: ${classifiedCount} ads`);
    console.log(`     ❌ Errors: ${errorCount} ads`);

  } catch (error) {
    console.error('❌ Error in classification phase:', error);
    throw error;
  }
}

/**
 * Classify a batch of ads into the taxonomy (all in one LLM request)
 */
async function classifyBatchOfAds(ads, taxonomy, hookPatternsText, messagingPatternsText, conceptPatternsText, model) {
  // Format all ads for the prompt
  const adsText = ads.map((ad, index) => {
    return `
Ad ${index + 1}:
- Ad Name: ${ad.ad_name || 'Unknown'}
- Campaign Name: ${ad.campaign_name || 'Unknown'}
- Visual Description: ${ad.visual_description || 'Not available'}
- Text Overlay Description: ${ad.text_overlay_description || 'Not available'}
- Audio Description: ${ad.audio_description || 'Not available'}
- Most Distinct Thing: ${ad.most_distinct_thing || 'Not available'}
---`;
  }).join('\n');

  const prompt = CLASSIFY_ADS_PROMPT
    .replace('{count}', ads.length)
    .replace('{hook_patterns}', hookPatternsText)
    .replace('{messaging_patterns}', messagingPatternsText)
    .replace('{concept_patterns}', conceptPatternsText) + '\n\nADS TO CLASSIFY:\n\n' + adsText;

  const result = await model.generateContent(prompt);
  const response = await result.response;
  const text = response.text();

  // Parse JSON response
  let resultData;
  try {
    const cleanedText = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    resultData = JSON.parse(cleanedText);
  } catch (parseError) {
    console.error(`  ⚠️  Failed to parse JSON response:`, text.substring(0, 200));
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      resultData = JSON.parse(jsonMatch[0]);
    } else {
      throw new Error('No valid JSON found in response');
    }
  }

    // Validate and normalize classifications
    const classifications = [];
    for (let i = 0; i < ads.length; i++) {
      const classification = resultData.classifications?.find(c => c.ad_index === i + 1) || 
                          resultData.classifications?.[i];
      
      if (!classification) {
        classifications.push({
          hook_pattern: 'Other',
          messaging_pattern: 'Other',
          concept_pattern: 'Other'
        });
        continue;
      }

      // Validate patterns match taxonomy (handle both string and object formats)
      const getPatternName = (patternArray, patternValue) => {
        if (!patternValue || patternValue === 'undefined' || patternValue === 'null') return 'Other';
        const value = patternValue.toString().trim();
        
        // Check if it's a name match
        const found = patternArray.find(p => {
          const name = typeof p === 'string' ? p : p.name;
          return name === value || name.toLowerCase() === value.toLowerCase();
        });
        
        if (found) {
          return typeof found === 'string' ? found : found.name;
        }
        
        // Try to find closest match
        const patternNames = patternArray.map(p => typeof p === 'string' ? p : p.name);
        return findClosestPattern(value, patternNames) || 'Other';
      };

      let hookPattern = getPatternName(taxonomy.hook_patterns, classification.hook_pattern);
      let messagingPattern = getPatternName(taxonomy.messaging_patterns, classification.messaging_pattern);
      let conceptPattern = getPatternName(taxonomy.concept_patterns, classification.concept_pattern);

      classifications.push({
        hook_pattern: hookPattern,
        messaging_pattern: messagingPattern,
        concept_pattern: conceptPattern
      });
    }

  return classifications;
}

/**
 * Find closest matching pattern (simple string similarity)
 */
function findClosestPattern(givenPattern, taxonomyPatterns) {
  if (!givenPattern || typeof givenPattern !== 'string') {
    return null;
  }
  
  const givenLower = givenPattern.toLowerCase();
  let bestMatch = null;
  let bestScore = 0;

  for (const taxPattern of taxonomyPatterns) {
    if (!taxPattern) continue;
    
    // Handle both string and object formats
    const taxPatternName = typeof taxPattern === 'string' ? taxPattern : taxPattern.name;
    if (!taxPatternName || typeof taxPatternName !== 'string') continue;
    
    const taxLower = taxPatternName.toLowerCase();
    // Simple similarity: count common words
    const givenWords = givenLower.split(/\s+/).filter(w => w.length > 0);
    const taxWords = taxLower.split(/\s+/).filter(w => w.length > 0);
    const commonWords = givenWords.filter(w => taxWords.includes(w)).length;
    const score = commonWords / Math.max(givenWords.length, taxWords.length, 1);
    
    if (score > bestScore && score > 0.3) { // At least 30% similarity
      bestScore = score;
      bestMatch = taxPatternName;
    }
  }

  return bestMatch;
}

/**
 * Store taxonomy in database for future reference
 */
async function storeTaxonomy(taxonomy) {
  const query = `
    INSERT INTO t_pattern_taxonomy (
      account_id,
      hook_patterns,
      messaging_patterns,
      concept_patterns,
      created_at
    ) VALUES ($1, $2, $3, $4, NOW())
    ON CONFLICT (account_id) 
    DO UPDATE SET
      hook_patterns = EXCLUDED.hook_patterns,
      messaging_patterns = EXCLUDED.messaging_patterns,
      concept_patterns = EXCLUDED.concept_patterns,
      updated_at = NOW()
    RETURNING id
  `;

  await pool.query(query, [
    ACCOUNT_ID,
    JSON.stringify(taxonomy.hook_patterns),
    JSON.stringify(taxonomy.messaging_patterns),
    JSON.stringify(taxonomy.concept_patterns)
  ]);
}

/**
 * Get existing taxonomy from database
 */
async function getExistingTaxonomy() {
  const query = `
    SELECT hook_patterns, messaging_patterns, concept_patterns
    FROM t_pattern_taxonomy
    WHERE account_id = $1
    ORDER BY created_at DESC
    LIMIT 1
  `;

  const result = await pool.query(query, [ACCOUNT_ID]);
  if (result.rows.length > 0) {
    const row = result.rows[0];
    
    // Handle JSONB - PostgreSQL JSONB columns are automatically parsed by pg library
    // But sometimes they might be strings, so we need to handle both cases
    let hook_patterns, messaging_patterns, concept_patterns;
    
    try {
      // Check if it's already an array (JSONB parsed by pg)
      if (Array.isArray(row.hook_patterns)) {
        hook_patterns = row.hook_patterns;
        messaging_patterns = row.messaging_patterns;
        concept_patterns = row.concept_patterns;
      } else if (typeof row.hook_patterns === 'string') {
        // If it's a string, try to parse it
        try {
          hook_patterns = JSON.parse(row.hook_patterns);
          messaging_patterns = JSON.parse(row.messaging_patterns);
          concept_patterns = JSON.parse(row.concept_patterns);
        } catch (parseError) {
          // If parsing fails, the data might be corrupted - return null to regenerate
          console.warn('⚠️  Failed to parse taxonomy JSON, will regenerate:', parseError.message);
          return null;
        }
      } else {
        // If it's already an object (JSONB), use it directly
        hook_patterns = row.hook_patterns;
        messaging_patterns = row.messaging_patterns;
        concept_patterns = row.concept_patterns;
      }
      
      // Validate that we got arrays
      if (!Array.isArray(hook_patterns) || !Array.isArray(messaging_patterns) || !Array.isArray(concept_patterns)) {
        console.warn('⚠️  Taxonomy data is not in expected format, will regenerate');
        return null;
      }
      
    } catch (error) {
      console.error('❌ Error processing taxonomy from database:', error.message);
      return null;
    }
    
    return {
      hook_patterns,
      messaging_patterns,
      concept_patterns
    };
  }
  return null;
}

/**
 * Update asset with derived patterns
 * Also updates all other ads with the same asset_url to ensure consistency
 */
async function updateAssetPatterns(assetId, accountId, patterns, assetUrl = null) {
  // First, update the specific asset
  const updateQuery = `
    UPDATE t_asset_analysis
    SET 
      hook_pattern = $1,
      messaging_pattern = $2,
      concept_pattern = $3,
      updated_at = NOW()
    WHERE asset_id = $4 AND account_id = $5
    RETURNING id
  `;

  await pool.query(updateQuery, [
    patterns.hook_pattern,
    patterns.messaging_pattern,
    patterns.concept_pattern,
    assetId,
    accountId
  ]);

  // If asset_url is provided, also update all other ads with the same asset_url
  if (assetUrl) {
    const updateByUrlQuery = `
      UPDATE t_asset_analysis
      SET 
        hook_pattern = $1,
        messaging_pattern = $2,
        concept_pattern = $3,
        updated_at = NOW()
      WHERE asset_url = $4 
        AND account_id = $5
        AND asset_id != $6
      RETURNING id
    `;

    const result = await pool.query(updateByUrlQuery, [
      patterns.hook_pattern,
      patterns.messaging_pattern,
      patterns.concept_pattern,
      assetUrl,
      accountId,
      assetId
    ]);
    
    if (result.rowCount > 0) {
      console.log(`    🔗 Also updated ${result.rowCount} other ad(s) with same asset_url`);
    }
  }
}

/**
 * Main function
 */
async function generateDerivedPatterns() {
  try {
    console.log(`🚀 Starting clustered pattern generation for account: ${ACCOUNT_ID}`);
    
    const allAssets = await getAssetsNeedingAnalysis();
    console.log(`📊 Found ${allAssets.length} assets needing pattern analysis`);

    if (allAssets.length === 0) {
      console.log('✅ All assets already have derived patterns!');
      return;
    }

    // Check if we have an existing taxonomy
    let taxonomy = await getExistingTaxonomy();
    
    if (!taxonomy) {
      // Phase 1: Discover taxonomy through 4 iterations of 30% sampling
      // Each iteration builds upon the previous patterns to cover ~100% of ads
      console.log(`\n📊 Phase 1: Discovering taxonomy through ${SAMPLE_ITERATIONS} iterations of ${(SAMPLE_PERCENTAGE * 100).toFixed(0)}% sampling`);
      console.log(`  This will cover approximately ${(SAMPLE_ITERATIONS * SAMPLE_PERCENTAGE * 100).toFixed(0)}% of ads (with overlap)`);
      
      let allSampledAdIds = new Set(); // Track which ad IDs we've sampled
      let currentTaxonomy = null;
      
      for (let iteration = 1; iteration <= SAMPLE_ITERATIONS; iteration++) {
        console.log(`\n  🔄 Iteration ${iteration}/${SAMPLE_ITERATIONS}:`);
        
        // Get ads that haven't been sampled yet
        const availableAds = allAssets.filter(ad => !allSampledAdIds.has(ad.id));
        const remainingCount = availableAds.length;
        
        // If we've sampled most ads, allow some overlap by resetting
        if (remainingCount < allAssets.length * 0.1) {
          console.log(`    ℹ️  Most ads already sampled, allowing overlap for iteration ${iteration}`);
          allSampledAdIds.clear(); // Reset to allow overlap
        }
        
        // Sample 30% of total ads (not remaining), but prefer unsampled ones
        const targetSampleSize = Math.max(1, Math.floor(allAssets.length * SAMPLE_PERCENTAGE));
        let sampleAds;
        
        if (availableAds.length >= targetSampleSize) {
          // We have enough unsampled ads, sample from them
          sampleAds = randomSample(availableAds, 1.0).slice(0, targetSampleSize);
        } else {
          // Not enough unsampled ads, sample all available + some from already sampled
          const allAdsShuffled = randomSample(allAssets, 1.0);
          sampleAds = allAdsShuffled.slice(0, targetSampleSize);
        }
        
        // Track sampled ads
        sampleAds.forEach(ad => allSampledAdIds.add(ad.id));
        
        console.log(`    📊 Sampling ${sampleAds.length} ads (${((sampleAds.length / allAssets.length) * 100).toFixed(1)}% of total)`);
        console.log(`    📈 Total unique ads sampled so far: ${allSampledAdIds.size} (${((allSampledAdIds.size / allAssets.length) * 100).toFixed(1)}%)`);
        
        // Discover/refine taxonomy with this sample, building upon previous patterns
        currentTaxonomy = await discoverPatternTaxonomy(sampleAds, currentTaxonomy);
        
        // Store taxonomy after each iteration
        await storeTaxonomy(currentTaxonomy);
        
        // Small delay between iterations
        if (iteration < SAMPLE_ITERATIONS) {
          console.log(`    ⏳ Waiting ${DELAY_BETWEEN_REQUESTS / 1000}s before next iteration...`);
          await new Promise(resolve => setTimeout(resolve, DELAY_BETWEEN_REQUESTS));
        }
      }
      
      taxonomy = currentTaxonomy;
      console.log(`\n  ✅ Taxonomy discovery complete after ${SAMPLE_ITERATIONS} iterations!`);

      // Phase 2: Classify ALL ads into the final discovered taxonomy
      console.log(`\n📋 Phase 2: Classifying all ${allAssets.length} ads into discovered taxonomy...`);
      await classifyAdsIntoPatterns(allAssets, taxonomy);
    } else {
      // Use existing taxonomy and classify remaining ads
      console.log(`\n📋 Using existing taxonomy:`);
      console.log(`     Hook Patterns: ${taxonomy.hook_patterns.length} patterns`);
      console.log(`     Messaging Patterns: ${taxonomy.messaging_patterns.length} patterns`);
      console.log(`     Concept Patterns: ${taxonomy.concept_patterns.length} patterns`);
      
      await classifyAdsIntoPatterns(allAssets, taxonomy);
    }

    console.log(`\n✨ Pattern generation complete!`);

  } catch (error) {
    console.error('❌ Fatal error:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

// Run the script
if (require.main === module) {
  generateDerivedPatterns()
    .then(() => {
      console.log('\n🎉 Script completed successfully!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('\n💥 Script failed:', error);
      process.exit(1);
    });
}

module.exports = { generateDerivedPatterns };

