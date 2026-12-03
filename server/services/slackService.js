/**
 * Slack Service
 * Handles sending messages to Slack channels via webhook
 * 
 * Behavior:
 * - When a trend is created, notifications are sent to ALL clients who have installed the Slack app
 * - Each client installs the app via OAuth and receives notifications in their own Slack channel
 * - Falls back to global webhook (SLACK_WEBHOOK_URL) if no clients have installed the app
 * 
 * OAuth Setup:
 * 1. Go to https://api.slack.com/apps
 * 2. Create a new app or select existing app
 * 3. Go to "OAuth & Permissions" and add redirect URI
 * 4. Go to "Incoming Webhooks" and activate it
 * 5. Add scopes: incoming-webhook
 * 6. Set SLACK_CLIENT_ID and SLACK_CLIENT_SECRET in .env
 */

const axios = require('axios');
const { Pool } = require('pg');
require('dotenv').config();

class SlackService {
  constructor() {
    this.globalWebhookUrl = process.env.SLACK_WEBHOOK_URL;
    this.db = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }
    });
    
    // Service is enabled if global webhook exists OR OAuth is configured
    this.enabled = !!this.globalWebhookUrl || !!(process.env.SLACK_CLIENT_ID && process.env.SLACK_CLIENT_SECRET);
    
    if (!this.enabled) {
      console.warn('⚠️  Slack not configured. Slack notifications disabled.');
      console.warn('   Option 1: Add SLACK_WEBHOOK_URL to .env (global webhook)');
      console.warn('   Option 2: Set SLACK_CLIENT_ID and SLACK_CLIENT_SECRET for OAuth (per-user webhooks)');
    }
  }

  /**
   * Get webhook URL for a specific user
   * Falls back to global webhook if user doesn't have one configured
   * @param {number|string} userId - User ID
   * @returns {Promise<string|null>} - Webhook URL or null
   */
  async getUserWebhookUrl(userId) {
    if (!userId) {
      console.log('🔔 Slack: No userId provided, using global webhook');
      return this.globalWebhookUrl || null;
    }

    try {
      // Convert userId to integer for database query (users.id is INTEGER)
      const userIdInt = typeof userId === 'string' ? parseInt(userId, 10) : userId;
      
      if (isNaN(userIdInt)) {
        console.log(`🔔 Slack: Invalid userId format: ${userId}, using global webhook`);
        return this.globalWebhookUrl || null;
      }

      // Try to get user's webhook URL from database
      const result = await this.db.query(
        'SELECT slack_webhook_url FROM users WHERE id = $1',
        [userIdInt]
      );

      if (result.rows.length > 0 && result.rows[0].slack_webhook_url) {
        console.log(`🔔 Slack: Found user webhook for userId ${userIdInt}`);
        return result.rows[0].slack_webhook_url;
      } else {
        console.log(`🔔 Slack: No user webhook found for userId ${userIdInt} (user exists: ${result.rows.length > 0}), falling back to global webhook`);
      }
    } catch (error) {
      console.error('Error fetching user webhook URL:', error);
    }

    // Fall back to global webhook
    return this.globalWebhookUrl || null;
  }

  /**
   * Send a message to Slack channel
   * @param {string} text - Message text
   * @param {Object} options - Additional options (blocks, attachments, userId, etc.)
   * @param {number|string} options.userId - User ID to use their webhook (optional)
   * @returns {Promise<boolean>} - Success status
   */
  async sendMessage(text, options = {}) {
    if (!this.enabled) {
      console.log('Slack notification (disabled):', text);
      return false;
    }

    // Get webhook URL
    // For trend notifications, always use global webhook (not per-user)
    // Per-user webhooks are available for other notification types if needed
    const webhookUrl = options.userId && options.useUserWebhook
      ? await this.getUserWebhookUrl(options.userId)
      : this.globalWebhookUrl;

    if (!webhookUrl) {
      console.log('🔔 Slack notification (no webhook configured):', text);
      return false;
    }

    try {
      const payload = {
        text: text,
        ...options
      };

      // Remove userId from payload (not part of Slack API)
      delete payload.userId;

      // If blocks are provided, use them instead of text
      if (options.blocks && options.blocks.length > 0) {
        payload.blocks = options.blocks;
        delete payload.text; // Blocks take precedence
      }

      console.log(`🔔 Slack: Sending notification to webhook (userId: ${options.userId || 'global'})`);
      const response = await axios.post(webhookUrl, payload, {
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (response.status === 200) {
        console.log(`✅ Slack: Notification sent successfully (userId: ${options.userId || 'global'})`);
      }
      return response.status === 200;
    } catch (error) {
      console.error('❌ Slack: Error sending message:', error.message);
      if (error.response) {
        console.error('❌ Slack webhook error:', error.response.status, error.response.data);
      }
      return false;
    }
  }

  /**
   * Send a formatted notification about a new trend
   * Sends to ALL clients who have installed the Slack app (all users with slack_webhook_url)
   * @param {Object} trendData - Trend information (name, description, hook, videoUrls, etc.)
   * @returns {Promise<boolean>} - Success status
   */
  async notifyNewTrend(trendData) {
    const {
      trendName,
      trendId,
      userId,
      videoCount = 0,
      status = 'pending',
      trendType = 'format',
      userName = null,
      description = null,
      whyItWorks = null,
      hook = null,
      template = null,
      videoUrls = [],
      keyHashtags = []
    } = trendData;

    const blocks = [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: '🎬 New Trend Added',
          emoji: true
        }
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Trend Name:*\n${trendName || 'Untitled'}`
          },
          {
            type: 'mrkdwn',
            text: `*Status:*\n${status}`
          },
          {
            type: 'mrkdwn',
            text: `*Type:*\n${trendType}`
          },
          {
            type: 'mrkdwn',
            text: `*Videos:*\n${videoCount}`
          }
        ]
      }
    ];

    // Trend ID
    if (trendId) {
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Trend ID:* ${trendId}`
        }
      });
    }

    // Description / Why it works (truncate if long for Slack's 3000-char limit)
    const descText = description || whyItWorks;
    if (descText && String(descText).trim()) {
      const truncated = String(descText).trim().slice(0, 2800);
      const suffix = String(descText).length > 2800 ? '…' : '';
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Description / Why it works:*\n${truncated}${suffix}`
        }
      });
    }

    // Hook summary (visual, text_overlay, sound)
    if (hook && typeof hook === 'object') {
      const parts = [];
      if (hook.visual && String(hook.visual).trim()) parts.push(`• *Visual:* ${String(hook.visual).trim().slice(0, 500)}`);
      if (hook.text_overlay && String(hook.text_overlay).trim()) parts.push(`• *Text overlay:* ${String(hook.text_overlay).trim().slice(0, 500)}`);
      if (hook.sound && String(hook.sound).trim()) parts.push(`• *Sound:* ${String(hook.sound).trim().slice(0, 500)}`);
      if (parts.length > 0) {
        blocks.push({
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*Hook:*\n${parts.join('\n')}`
          }
        });
      }
    }

    // Template summary
    if (template && typeof template === 'object') {
      const parts = [];
      if (template.visual && String(template.visual).trim()) parts.push(`• *Visual:* ${String(template.visual).trim().slice(0, 500)}`);
      if (template.text_overlay && String(template.text_overlay).trim()) parts.push(`• *Text overlay:* ${String(template.text_overlay).trim().slice(0, 500)}`);
      if (template.sound && String(template.sound).trim()) parts.push(`• *Sound:* ${String(template.sound).trim().slice(0, 500)}`);
      if (parts.length > 0) {
        blocks.push({
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*Template:*\n${parts.join('\n')}`
          }
        });
      }
    }

    // Related video URLs
    if (Array.isArray(videoUrls) && videoUrls.length > 0) {
      const urlList = videoUrls.slice(0, 15).map((url, i) => `<${url}|Video ${i + 1}>`).join('\n');
      const more = videoUrls.length > 15 ? `\n_…and ${videoUrls.length - 15} more_` : '';
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Related videos:*\n${urlList}${more}`
        }
      });
    }

    // Key hashtags
    if (Array.isArray(keyHashtags) && keyHashtags.length > 0) {
      const tags = keyHashtags.slice(0, 20).map(t => (t && String(t).trim()) ? `#${String(t).replace(/^#/, '')}` : null).filter(Boolean);
      if (tags.length > 0) {
        blocks.push({
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*Hashtags:* ${tags.join(' ')}`
          }
        });
      }
    }

    // Created by
    if (userName) {
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Created by:* ${userName}`
        }
      });
    }

    // Timestamp
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `Created at ${new Date().toLocaleString()}`
        }
      ]
    });

    // Send to ALL clients who have installed the Slack app
    console.log(`🔔 Slack: notifyNewTrend called for trendName: ${trendName} (created by: ${userName || userId || 'unknown'})`);
    
    try {
      // Get all users who have installed the Slack app
      const result = await this.db.query(
        'SELECT id, email, slack_webhook_url FROM users WHERE slack_webhook_url IS NOT NULL AND slack_webhook_url != \'\''
      );

      const webhookUrls = result.rows.map(row => row.slack_webhook_url).filter(url => url);

      if (webhookUrls.length === 0) {
        console.log('🔔 Slack: No clients have installed the Slack app, falling back to global webhook');
        // Fall back to global webhook if no clients have installed
        if (this.globalWebhookUrl) {
          return await this.sendMessage('', { blocks });
        } else {
          console.log('🔔 Slack: No webhooks configured (neither client webhooks nor global webhook)');
          return false;
        }
      }

      console.log(`🔔 Slack: Sending notification to ${webhookUrls.length} client(s) who have installed the app`);

      // Send to all client webhooks
      const sendPromises = webhookUrls.map(async (webhookUrl, index) => {
        try {
          const response = await axios.post(webhookUrl, { blocks }, {
            headers: {
              'Content-Type': 'application/json',
            },
          });
          if (response.status === 200) {
            console.log(`✅ Slack: Notification sent successfully to client ${index + 1}/${webhookUrls.length}`);
            return true;
          }
          return false;
        } catch (error) {
          console.error(`❌ Slack: Error sending to client ${index + 1}/${webhookUrls.length}:`, error.message);
          if (error.response) {
            console.error(`❌ Slack webhook error:`, error.response.status, error.response.data);
          }
          return false;
        }
      });

      const results = await Promise.all(sendPromises);
      const successCount = results.filter(r => r === true).length;
      
      console.log(`🔔 Slack: Sent to ${successCount}/${webhookUrls.length} clients successfully`);
      return successCount > 0;
    } catch (error) {
      console.error('❌ Slack: Error fetching client webhooks:', error);
      // Fall back to global webhook on error
      if (this.globalWebhookUrl) {
        console.log('🔔 Slack: Falling back to global webhook due to error');
        return await this.sendMessage('', { blocks });
      }
      return false;
    }
  }

  /**
   * Send a simple text notification
   * @param {string} message - Message to send
   * @returns {Promise<boolean>} - Success status
   */
  async notify(message) {
    return await this.sendMessage(message);
  }
}

module.exports = new SlackService();
