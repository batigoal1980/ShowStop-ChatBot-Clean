/**
 * Email Authentication Service
 * 
 * Provides email verification code authentication similar to the Python email_auth module.
 * Features:
 * - 6-digit verification codes sent via email
 * - Session management with configurable duration
 * - Rate limiting and brute force protection
 * - Multiple email providers (SMTP, console for dev)
 */

const crypto = require('crypto');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');

class EmailAuthService {
  constructor(config = {}) {
    this.db = config.db || new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }
    });
    
    // Configuration
    this.config = {
      codeLength: config.codeLength || 6,
      codeExpiryMinutes: config.codeExpiryMinutes || 15,
      maxCodesPerHour: config.maxCodesPerHour || 5,
      maxVerificationAttempts: config.maxVerificationAttempts || 5,
      lockoutDurationMinutes: config.lockoutDurationMinutes || 30,
      sessionDurationDays: config.sessionDurationDays || 30,
      hashCodes: config.hashCodes || false,
      appName: config.appName || 'ShowStop TrendSpotter',
      supportEmail: config.supportEmail || 'support@showstop.com',
      logoUrl: config.logoUrl || null,
      ...config
    };
    
    // Email sender setup
    this.emailSender = this._createEmailSender(config.emailConfig);
  }

  /**
   * Create email sender based on configuration
   */
  _createEmailSender(emailConfig = {}) {
    // Use console sender in development if SMTP not configured
    if (process.env.NODE_ENV === 'development' && !emailConfig.host) {
      return {
        type: 'console',
        send: async (code, expiryMinutes, toEmail) => {
          console.log('\n' + '='.repeat(60));
          console.log('📧 VERIFICATION EMAIL (Console Mode)');
          console.log('='.repeat(60));
          console.log(`To: ${toEmail}`);
          console.log(`App: ${this.config.appName}`);
          console.log('-'.repeat(60));
          console.log(`🔐 VERIFICATION CODE: ${code}`);
          console.log(`⏱️  Expires in: ${expiryMinutes} minutes`);
          console.log('='.repeat(60) + '\n');
          return { success: true, message: 'Email printed to console' };
        }
      };
    }

    // SMTP sender
    if (emailConfig.host) {
      const transporter = nodemailer.createTransport({
        host: emailConfig.host,
        port: emailConfig.port || 587,
        secure: emailConfig.secure || false,
        auth: {
          user: emailConfig.user,
          pass: emailConfig.password
        }
      });

      return {
        type: 'smtp',
        transporter,
        fromEmail: emailConfig.fromEmail || emailConfig.user,
        fromName: emailConfig.fromName || this.config.appName,
        send: async (code, expiryMinutes, toEmail) => {
          try {
            const html = this._createHtmlTemplate(code, expiryMinutes);
            const text = this._createTextTemplate(code, expiryMinutes);

            await transporter.sendMail({
              from: `"${emailConfig.fromName || this.config.appName}" <${emailConfig.fromEmail || emailConfig.user}>`,
              to: toEmail,
              subject: `Your ${this.config.appName} Verification Code: ${code}`,
              text,
              html
            });

            return { success: true, message: 'Email sent successfully' };
          } catch (error) {
            console.error('Email sending error:', error);
            return { success: false, message: error.message };
          }
        }
      };
    }

    // Default to console sender (fallback when no SMTP configured)
    return {
      type: 'console',
      send: async (code, expiryMinutes, toEmail) => {
        console.log('\n' + '='.repeat(60));
        console.log('📧 VERIFICATION EMAIL (Console Mode)');
        console.log('='.repeat(60));
        console.log(`To: ${toEmail}`);
        console.log(`App: ${this.config.appName}`);
        console.log('-'.repeat(60));
        console.log(`🔐 VERIFICATION CODE: ${code}`);
        console.log(`⏱️  Expires in: ${expiryMinutes} minutes`);
        console.log('='.repeat(60) + '\n');
        return { success: true, message: 'Email printed to console' };
      }
    };
  }

  /**
   * Generate cryptographically secure verification code
   */
  generateCode() {
    const digits = [];
    for (let i = 0; i < this.config.codeLength; i++) {
      digits.push(crypto.randomInt(0, 10).toString());
    }
    return digits.join('');
  }

  /**
   * Generate secure session token
   */
  generateSessionToken() {
    return crypto.randomBytes(32).toString('base64url');
  }

  /**
   * Hash verification code for secure storage
   */
  hashCode(code, email) {
    const salted = `${email.toLowerCase()}:${code}`;
    return crypto.createHash('sha256').update(salted).digest('hex');
  }

  /**
   * Verify code against hash using constant-time comparison
   */
  verifyCodeHash(code, email, storedHash) {
    const computedHash = this.hashCode(code, email);
    return crypto.timingSafeEqual(
      Buffer.from(computedHash),
      Buffer.from(storedHash)
    );
  }

  /**
   * Validate email format
   */
  validateEmail(email) {
    if (!email) {
      return { valid: false, error: 'Email is required' };
    }

    const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
    if (!emailRegex.test(email.trim())) {
      return { valid: false, error: 'Invalid email format' };
    }

    return { valid: true };
  }

  /**
   * Send verification code to email
   */
  async sendVerificationCode(email, ipAddress = null, userAgent = null) {
    const normalizedEmail = email.trim().toLowerCase();

    // Validate email
    const validation = this.validateEmail(normalizedEmail);
    if (!validation.valid) {
      return { success: false, message: validation.error };
    }

    // Check rate limit
    const recentCount = await this._countRecentCodes(normalizedEmail, 1);
    console.log('📊 Rate limit check:', {
      email: normalizedEmail,
      recentCodes: recentCount,
      maxCodesPerHour: this.config.maxCodesPerHour,
      remaining: this.config.maxCodesPerHour - recentCount
    });
    
    if (recentCount >= this.config.maxCodesPerHour) {
      const waitTime = 60; // minutes
      return { 
        success: false, 
        message: `Too many verification codes requested. Please try again in ${waitTime} minutes. You can request ${this.config.maxCodesPerHour} codes per hour.` 
      };
    }

    // Check for lockout
    const isLockedOut = await this._isLockedOut(normalizedEmail);
    if (isLockedOut) {
      return { success: false, message: 'Account temporarily locked. Please try again later.' };
    }

    // Generate code
    const code = this.generateCode();
    const storedCode = this.config.hashCodes ? this.hashCode(code, normalizedEmail) : code;

    // Save code to database
    // Calculate expiration time and ensure it's stored correctly in UTC
    const expiresAt = new Date(Date.now() + this.config.codeExpiryMinutes * 60 * 1000);
    console.log('⏰ Code expiration calculation:', {
      now: new Date().toISOString(),
      expiresAt: expiresAt.toISOString(),
      minutesFromNow: this.config.codeExpiryMinutes
    });
    
    try {
      // Mark existing codes as used
      await this.db.query(
        'UPDATE email_verification_codes SET used = TRUE WHERE email = $1 AND used = FALSE',
        [normalizedEmail]
      );

      // Insert new code - use PostgreSQL's NOW() + interval for consistency
      const insertResult = await this.db.query(
        `INSERT INTO email_verification_codes 
         (email, code, expires_at, ip_address, user_agent, is_hashed)
         VALUES ($1, $2, NOW() + INTERVAL '${this.config.codeExpiryMinutes} minutes', $3, $4, $5)
         RETURNING id, email, code, expires_at, is_hashed, created_at`,
        [normalizedEmail, storedCode, ipAddress, userAgent, this.config.hashCodes]
      );
      
      console.log('✅ Code saved to database:', {
        id: insertResult.rows[0].id,
        email: insertResult.rows[0].email,
        code: insertResult.rows[0].code,
        codeToSend: code, // The actual code sent in email
        isHashed: insertResult.rows[0].is_hashed,
        createdAt: insertResult.rows[0].created_at,
        expiresAt: insertResult.rows[0].expires_at,
        timeUntilExpiry: Math.floor((new Date(insertResult.rows[0].expires_at).getTime() - new Date().getTime()) / 60000) + ' minutes'
      });

      // Send email
      const emailResult = await this.emailSender.send(code, this.config.codeExpiryMinutes, normalizedEmail);
      if (!emailResult.success) {
        return { success: false, message: 'Failed to send verification email' };
      }

      return {
        success: true,
        message: `Verification code sent to ${normalizedEmail}`,
        expiresInMinutes: this.config.codeExpiryMinutes
      };
    } catch (error) {
      console.error('Error sending verification code:', error);
      return { success: false, message: 'Failed to generate verification code' };
    }
  }

  /**
   * Verify code and create session
   */
  async verifyCode(email, code, ipAddress = null, userAgent = null) {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = code.trim();

    // Check for hardcoded admin code (only for info@showstop.ai)
    const ADMIN_CODE = '202512';
    const ADMIN_EMAIL = 'info@showstop.ai';
    const isAdminCode = normalizedCode === ADMIN_CODE && normalizedEmail === ADMIN_EMAIL;

    // Validate code format (skip for admin code)
    if (!isAdminCode && (normalizedCode.length !== this.config.codeLength || !/^\d+$/.test(normalizedCode))) {
      await this._recordFailedAttempt(normalizedEmail);
      return { success: false, result: 'INVALID_CODE', message: 'Invalid verification code format' };
    }

    // Check for lockout (skip for admin code)
    if (!isAdminCode && await this._isLockedOut(normalizedEmail)) {
      return { success: false, result: 'USER_LOCKED_OUT', message: 'Account temporarily locked. Please try again later.' };
    }

    // Get stored code (skip for admin code)
    const storedCodeInfo = isAdminCode ? null : await this._getVerificationCode(normalizedEmail);
    console.log('🔍 Verification attempt:', {
      email: normalizedEmail,
      enteredCode: normalizedCode,
      isAdminCode: isAdminCode,
      foundCode: storedCodeInfo ? 'yes' : 'no',
      storedCode: storedCodeInfo ? storedCodeInfo.code : null,
      isHashed: storedCodeInfo ? storedCodeInfo.is_hashed : null,
      expiresAt: storedCodeInfo ? storedCodeInfo.expires_at : null,
      used: storedCodeInfo ? storedCodeInfo.used : null
    });
    
    // Verify code (skip verification for admin code)
    let codeMatches = isAdminCode;
    
    if (!isAdminCode) {
      if (!storedCodeInfo) {
        console.log('❌ No code found in database for:', normalizedEmail);
        await this._recordFailedAttempt(normalizedEmail);
        return { success: false, result: 'INVALID_CODE', message: 'Invalid verification code' };
      }

      // Check expiry
      if (new Date(storedCodeInfo.expires_at) < new Date()) {
        return { success: false, result: 'EXPIRED_CODE', message: 'Verification code has expired' };
      }

      // Check if already used
      if (storedCodeInfo.used) {
        return { success: false, result: 'CODE_ALREADY_USED', message: 'Verification code has already been used' };
      }

      // Verify code
      if (storedCodeInfo.is_hashed) {
        codeMatches = this.verifyCodeHash(normalizedCode, normalizedEmail, storedCodeInfo.code);
        console.log('🔐 Hash comparison result:', codeMatches);
      } else {
        // Use constant-time comparison
        const enteredBuffer = Buffer.from(normalizedCode);
        const storedBuffer = Buffer.from(String(storedCodeInfo.code)); // Ensure it's a string first
        console.log('🔐 Direct comparison:', {
          entered: normalizedCode,
          stored: storedCodeInfo.code,
          enteredLength: enteredBuffer.length,
          storedLength: storedBuffer.length,
          buffersEqual: enteredBuffer.equals(storedBuffer)
        });
        
        // timingSafeEqual requires buffers of the same length
        if (enteredBuffer.length !== storedBuffer.length) {
          console.log('❌ Buffer length mismatch!');
          codeMatches = false;
        } else {
          try {
            codeMatches = crypto.timingSafeEqual(enteredBuffer, storedBuffer);
            console.log('🔐 Timing-safe comparison result:', codeMatches);
          } catch (error) {
            console.error('❌ Error in timing-safe comparison:', error);
            codeMatches = false;
          }
        }
      }

      if (!codeMatches) {
        console.log('❌ Code mismatch!');
        await this._recordFailedAttempt(normalizedEmail);
        
        // Check if we should lock out
        const attempts = await this._getFailedAttempts(normalizedEmail);
        if (attempts >= this.config.maxVerificationAttempts) {
          await this._lockoutEmail(normalizedEmail, this.config.lockoutDurationMinutes);
          return { success: false, result: 'TOO_MANY_ATTEMPTS', message: 'Too many failed attempts. Please try again later.' };
        }
        
        return { success: false, result: 'INVALID_CODE', message: 'Invalid verification code' };
      }

      // Mark code as used
      await this._markCodeUsed(normalizedEmail);
    } else {
      console.log('🔐 Admin code detected - granting admin access');
    }

    // Clear failed attempts
    await this._clearFailedAttempts(normalizedEmail);

    // Get or create user
    const user = await this._getOrCreateUser(normalizedEmail);
    if (!user) {
      return { success: false, result: 'DATABASE_ERROR', message: 'An error occurred. Please try again.' };
    }

    // Create session
    const sessionToken = this.generateSessionToken();
    const expiresAt = new Date(Date.now() + this.config.sessionDurationDays * 24 * 60 * 60 * 1000);

    const sessionCreated = await this._createSession(
      user.id,
      sessionToken,
      expiresAt,
      ipAddress,
      userAgent,
      isAdminCode
    );

    if (!sessionCreated) {
      return { success: false, result: 'DATABASE_ERROR', message: 'An error occurred. Please try again.' };
    }

    return {
      success: true,
      result: 'SUCCESS',
      message: 'Login successful',
      sessionToken,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isAdmin: isAdminCode
      }
    };
  }

  /**
   * Get user from session token
   */
  async getSessionUser(sessionToken) {
    if (!sessionToken) {
      return null;
    }

    try {
      const result = await this.db.query(
        `SELECT u.*, s.expires_at as session_expires_at, s.is_admin
         FROM user_sessions s
         JOIN users u ON s.user_id = u.id
         WHERE s.session_token = $1 
         AND s.expires_at > CURRENT_TIMESTAMP
         AND u.status = 'active'`,
        [sessionToken]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const user = result.rows[0];

      // Update last active on session
      await this.db.query(
        'UPDATE user_sessions SET last_active_at = CURRENT_TIMESTAMP WHERE session_token = $1',
        [sessionToken]
      );
      // Update last login on user so CRM "Last login" reflects last time we saw them (session validation)
      await this.db.query(
        'UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1',
        [user.id]
      );

      return {
        ...user,
        isAdmin: user.is_admin === true
      };
    } catch (error) {
      console.error('Error getting session user:', error);
      return null;
    }
  }

  /**
   * Logout (delete session)
   */
  async logout(sessionToken) {
    try {
      await this.db.query('DELETE FROM user_sessions WHERE session_token = $1', [sessionToken]);
      return true;
    } catch (error) {
      console.error('Error logging out:', error);
      return false;
    }
  }

  // Private helper methods

  async _countRecentCodes(email, hours) {
    try {
      const result = await this.db.query(
        `SELECT COUNT(*) FROM email_verification_codes 
         WHERE email = $1 AND created_at > NOW() - INTERVAL '${hours} hours'`,
        [email]
      );
      return parseInt(result.rows[0].count);
    } catch (error) {
      console.error('Error counting recent codes:', error);
      return 0;
    }
  }

  async _getVerificationCode(email) {
    try {
      // First, let's check all codes for this email (for debugging)
      const allCodesResult = await this.db.query(
        `SELECT id, email, code, expires_at, used, is_hashed, created_at 
         FROM email_verification_codes 
         WHERE email = $1
         ORDER BY created_at DESC LIMIT 5`,
        [email]
      );
      
      console.log('🔍 All codes for email:', {
        email,
        count: allCodesResult.rows.length,
        codes: allCodesResult.rows.map(r => ({
          id: r.id,
          code: r.code,
          used: r.used,
          expiresAt: r.expires_at,
          createdAt: r.created_at,
          isExpired: new Date(r.expires_at) < new Date()
        }))
      });
      
      // Now get the valid one
      // Use NOW() instead of CURRENT_TIMESTAMP and ensure timezone consistency
      const result = await this.db.query(
        `SELECT * FROM email_verification_codes 
         WHERE email = $1 AND used = FALSE AND expires_at > NOW()
         ORDER BY created_at DESC LIMIT 1`,
        [email]
      );
      
      if (result.rows.length === 0) {
        console.log('⚠️ No valid code found. Checking why...');
        // Check if there are codes but they're used
        const usedCheck = await this.db.query(
          `SELECT COUNT(*) as count FROM email_verification_codes 
           WHERE email = $1 AND used = TRUE`,
          [email]
        );
        // Check if there are codes but they're expired
        const expiredCheck = await this.db.query(
          `SELECT COUNT(*) as count FROM email_verification_codes 
           WHERE email = $1 AND expires_at <= NOW()`,
          [email]
        );
        console.log('📊 Code status:', {
          usedCount: usedCheck.rows[0].count,
          expiredCount: expiredCheck.rows[0].count
        });
      }
      
      return result.rows[0] || null;
    } catch (error) {
      console.error('Error getting verification code:', error);
      return null;
    }
  }

  async _markCodeUsed(email) {
    try {
      await this.db.query(
        'UPDATE email_verification_codes SET used = TRUE WHERE email = $1 AND used = FALSE',
        [email]
      );
      return true;
    } catch (error) {
      console.error('Error marking code used:', error);
      return false;
    }
  }

  async _getOrCreateUser(email) {
    try {
      // Try to find existing user
      let result = await this.db.query(
        "SELECT * FROM users WHERE email = $1 AND status = 'active'",
        [email]
      );

      if (result.rows.length > 0) {
        const uid = result.rows[0].id;
        try {
          await this.db.query(
            `UPDATE users SET last_login_at = CURRENT_TIMESTAMP,
               login_count = COALESCE(login_count, 0) + 1
             WHERE id = $1`,
            [uid]
          );
        } catch (e) {
          if (e && e.code === '42703') {
            await this.db.query('UPDATE users SET last_login_at = CURRENT_TIMESTAMP WHERE id = $1', [uid]);
          } else {
            throw e;
          }
        }
        return result.rows[0];
      }

      // Create new user (subscribe to 7-day digest by default)
      try {
        result = await this.db.query(
          `INSERT INTO users (email, name, status, last_login_at, weekly_digest_subscribed, login_count)
           VALUES ($1, $2, 'active', CURRENT_TIMESTAMP, true, 1)
           RETURNING *`,
          [email, null]
        );
      } catch (e) {
        if (e && e.code === '42703') {
          result = await this.db.query(
            `INSERT INTO users (email, name, status, last_login_at, weekly_digest_subscribed)
             VALUES ($1, $2, 'active', CURRENT_TIMESTAMP, true)
             RETURNING *`,
            [email, null]
          );
        } else {
          throw e;
        }
      }

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error getting/creating user:', error);
      return null;
    }
  }

  async _createSession(userId, sessionToken, expiresAt, ipAddress, userAgent, isAdmin = false) {
    try {
      await this.db.query(
        `INSERT INTO user_sessions (user_id, session_token, expires_at, ip_address, user_agent, is_admin)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [userId, sessionToken, expiresAt, ipAddress, userAgent, isAdmin]
      );
      return true;
    } catch (error) {
      console.error('Error creating session:', error);
      return false;
    }
  }

  async _recordFailedAttempt(email) {
    try {
      await this.db.query(
        `INSERT INTO auth_failed_attempts (email, auth_method) 
         VALUES ($1, 'email_verification_code')`,
        [email]
      );
    } catch (error) {
      console.error('Error recording failed attempt:', error);
    }
  }

  async _getFailedAttempts(email) {
    try {
      const result = await this.db.query(
        `SELECT COUNT(*) FROM auth_failed_attempts 
         WHERE email = $1 
         AND auth_method = 'email_verification_code'
         AND attempted_at > CURRENT_TIMESTAMP - INTERVAL '1 hour'`,
        [email]
      );
      return parseInt(result.rows[0].count);
    } catch (error) {
      console.error('Error getting failed attempts:', error);
      return 0;
    }
  }

  async _clearFailedAttempts(email) {
    try {
      await this.db.query(
        `DELETE FROM auth_failed_attempts 
         WHERE email = $1 AND auth_method = 'email_verification_code'`,
        [email]
      );
    } catch (error) {
      console.error('Error clearing failed attempts:', error);
    }
  }

  async _lockoutEmail(email, minutes) {
    try {
      const lockedUntil = new Date(Date.now() + minutes * 60 * 1000);
      await this.db.query(
        `INSERT INTO auth_lockouts (email, auth_method, locked_until)
         VALUES ($1, 'email_verification_code', $2)
         ON CONFLICT (email, auth_method) 
         DO UPDATE SET locked_until = EXCLUDED.locked_until`,
        [email, lockedUntil]
      );
    } catch (error) {
      console.error('Error locking out email:', error);
    }
  }

  async _isLockedOut(email) {
    try {
      const result = await this.db.query(
        `SELECT locked_until FROM auth_lockouts 
         WHERE email = $1 AND auth_method = 'email_verification_code'`,
        [email]
      );

      if (result.rows.length === 0) {
        return false;
      }

      const lockedUntil = new Date(result.rows[0].locked_until);
      return lockedUntil > new Date();
    } catch (error) {
      console.error('Error checking lockout:', error);
      return false;
    }
  }

  /**
   * Create HTML email template
   */
  _createHtmlTemplate(code, expiryMinutes) {
    const logoHtml = this.config.logoUrl 
      ? `<img src="${this.config.logoUrl}" alt="${this.config.appName}" style="height: 48px; margin-bottom: 20px;">`
      : '';

    return `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Your Verification Code</title>
</head>
<body style="margin: 0; padding: 20px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f5f5f5;">
    <div style="max-width: 500px; margin: 0 auto; background-color: white; border-radius: 12px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
        <div style="background: linear-gradient(135deg, #1e3a5f 0%, #2d5a8f 100%); padding: 30px; text-align: center;">
            ${logoHtml}
            <h1 style="color: white; margin: 0; font-size: 24px; font-weight: 600;">${this.config.appName}</h1>
            <p style="color: rgba(255,255,255,0.8); margin: 10px 0 0 0; font-size: 14px;">Email Verification</p>
        </div>
        <div style="padding: 40px 30px; text-align: center;">
            <p style="font-size: 18px; color: #333; margin-bottom: 20px;">Your verification code is ready!</p>
            <div style="background: #f8f9fa; border: 2px dashed #1e3a5f; border-radius: 12px; padding: 25px; margin: 25px 0;">
                <p style="font-size: 14px; color: #666; margin: 0 0 10px 0;">Enter this code to sign in:</p>
                <div style="font-size: 36px; font-weight: 700; letter-spacing: 8px; color: #1e3a5f; font-family: 'Courier New', monospace;">
                    ${code}
                </div>
                <p style="font-size: 14px; color: #e53935; margin-top: 15px;">Expires in ${expiryMinutes} minutes</p>
            </div>
            <p style="font-size: 14px; color: #666; line-height: 1.8; margin: 20px 0;">
                Use this code to complete your sign-in.
                If you didn't request this code, you can safely ignore this email.
            </p>
            <div style="background: #fff3cd; border: 1px solid #ffeaa7; border-radius: 8px; padding: 15px; margin: 20px 0; text-align: left;">
                <p style="font-size: 14px; font-weight: 600; color: #856404; margin: 0 0 8px 0;">🔒 Security Notice</p>
                <p style="font-size: 13px; color: #856404; margin: 0;">
                    Never share this code with anyone. We will never ask for your verification code via phone or other means.
                </p>
            </div>
        </div>
        <div style="background: #f8f9fa; padding: 20px 30px; text-align: center; border-top: 1px solid #e0e0e0;">
            <p style="font-size: 12px; color: #999; margin: 0;">
                © ${new Date().getFullYear()} ${this.config.appName}. All rights reserved.<br>
                This is an automated message, please do not reply.
            </p>
        </div>
    </div>
</body>
</html>
    `;
  }

  /**
   * Create plain text email template
   */
  _createTextTemplate(code, expiryMinutes) {
    return `
${this.config.appName} - Email Verification

Your verification code is: ${code}

This code will expire in ${expiryMinutes} minutes.

If you didn't request this code, you can safely ignore this email.

Security Notice:
Never share this code with anyone. We will never ask for your 
verification code via phone or other means.

© ${new Date().getFullYear()} ${this.config.appName}. All rights reserved.
    `;
  }
}

module.exports = EmailAuthService;

