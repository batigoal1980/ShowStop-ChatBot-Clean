# Email Authentication Setup Guide

This guide explains how to set up email-based authentication for ShowStop ChatBot, replacing the previous password-based authentication system.

## Overview

The new authentication system uses email verification codes (6-digit OTP) instead of passwords. Users receive a verification code via email and enter it to log in.

## Features

- 🔐 **6-digit verification codes** sent via email
- 📧 **Multiple email providers**: SMTP (Gmail, Outlook, etc.) or console mode for development
- 💾 **PostgreSQL storage** for codes, users, and sessions
- 🛡️ **Security features**:
  - Cryptographically secure code generation
  - Constant-time code comparison
  - Rate limiting (codes per hour)
  - Brute force protection with lockouts
- 🔄 **Session management** with configurable duration (default: 30 days)

## Database Setup

1. Run the migration script to create the required tables:

```bash
npm run migrate-email-auth
```

This creates the following tables:
- `users` - User accounts
- `email_verification_codes` - Temporary verification codes
- `user_sessions` - Login sessions
- `auth_failed_attempts` - Failed attempt tracking
- `auth_lockouts` - Temporary lockouts

## Email Configuration

### Development Mode (Console)

In development mode, if SMTP is not configured, verification codes will be printed to the console instead of being sent via email. This is useful for local development.

### Production Mode (SMTP)

For production, configure SMTP settings using environment variables:

#### Gmail Setup

1. Enable 2-Step Verification on your Google account
2. Create an App Password: https://myaccount.google.com/apppasswords
3. Set the following environment variables:

```bash
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=youruser@example.com
SMTP_PASSWORD=your-app-password
SMTP_FROM_EMAIL=youruser@example.com
SMTP_FROM_NAME=ShowStop ChatBot
```

#### Outlook/Office 365 Setup

```bash
SMTP_HOST=smtp-mail.outlook.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-email@outlook.com
SMTP_PASSWORD=your-password
SMTP_FROM_EMAIL=your-email@outlook.com
SMTP_FROM_NAME=ShowStop ChatBot
```

#### Custom SMTP Server

```bash
SMTP_HOST=your-smtp-server.com
SMTP_PORT=587
SMTP_SECURE=false  # or true for SSL (port 465)
SMTP_USER=your-username
SMTP_PASSWORD=your-password
SMTP_FROM_EMAIL=noreply@yourdomain.com
SMTP_FROM_NAME=ShowStop ChatBot
```

## Environment Variables

Add these to your `.env` file:

```bash
# Email Authentication
APP_NAME=ShowStop ChatBot
SUPPORT_EMAIL=support@showstop.com

# SMTP Configuration (optional - defaults to console mode in development)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=youruser@example.com
SMTP_PASSWORD=your-app-password
SMTP_FROM_EMAIL=youruser@example.com
SMTP_FROM_NAME=ShowStop ChatBot

# Database (already configured)
DATABASE_URL=postgresql://...
```

## Installation

1. Install dependencies:

```bash
npm install
```

This will install:
- `cookie-parser` - For session cookie management
- `nodemailer` - For sending emails

2. Run the database migration:

```bash
npm run migrate-email-auth
```

3. Configure email settings in `.env` (optional for development)

4. Start the server:

```bash
npm run dev
```

## Usage

### User Flow

1. User enters their email address on the login page
2. System sends a 6-digit verification code to the email
3. User enters the code to complete login
4. Session is created and stored in a cookie

### API Endpoints

#### POST /api/auth/send-code
Send verification code to email.

**Request:**
```json
{
  "email": "user@example.com"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Verification code sent to user@example.com",
  "expiresInMinutes": 15
}
```

#### POST /api/auth/verify-code
Verify code and create session.

**Request:**
```json
{
  "email": "user@example.com",
  "code": "123456"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Login successful",
  "user": {
    "id": 1,
    "email": "user@example.com",
    "name": null
  },
  "sessionToken": "..."
}
```

#### GET /api/auth/status
Check authentication status.

**Response:**
```json
{
  "authenticated": true,
  "user": {
    "id": 1,
    "email": "user@example.com",
    "name": null
  }
}
```

#### POST /api/auth/logout
Logout current user.

**Response:**
```json
{
  "success": true,
  "message": "Logged out successfully"
}
```

## Security Features

### Rate Limiting
- Maximum 5 codes per email per hour (configurable)
- Maximum 5 failed verification attempts before lockout (configurable)
- Lockout duration: 30 minutes (configurable)

### Code Security
- Codes expire after 15 minutes (configurable)
- Codes are single-use (marked as used after verification)
- Constant-time comparison to prevent timing attacks

### Session Security
- Sessions stored in HTTP-only cookies
- Session duration: 30 days (configurable)
- Automatic cleanup of expired sessions

## Configuration Options

You can customize the authentication behavior by modifying the `EmailAuthService` configuration in `server/routes/auth.js`:

```javascript
const emailAuth = new EmailAuthService({
  db: pool,
  codeLength: 6,                    // Length of verification code
  codeExpiryMinutes: 15,            // Minutes until code expires
  maxCodesPerHour: 5,               // Max codes per email per hour
  maxVerificationAttempts: 5,        // Max failed attempts before lockout
  lockoutDurationMinutes: 30,       // Lockout duration
  sessionDurationDays: 30,          // Session duration
  appName: 'ShowStop ChatBot',
  supportEmail: 'support@showstop.com'
});
```

## Troubleshooting

### Codes not being sent

1. Check SMTP configuration in `.env`
2. In development, check console output (codes are printed to console if SMTP not configured)
3. Check server logs for email sending errors

### "Too many codes requested" error

- Wait 1 hour before requesting a new code
- Or adjust `maxCodesPerHour` in configuration

### Session not persisting

- Ensure cookies are enabled in browser
- Check CORS configuration allows credentials
- Verify `cookie-parser` middleware is installed and configured

## Migration from Password Auth

The old password-based authentication has been completely replaced. Users will need to:
1. Use their email address to log in
2. Enter the verification code sent to their email

No password migration is needed as passwords are no longer used.

## Support

For issues or questions, contact: support@showstop.com

