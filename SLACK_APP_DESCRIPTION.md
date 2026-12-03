# Slack App: Long Description & Installation URL

Use these in your Slack app configuration at [api.slack.com/apps](https://api.slack.com/apps) → your app → **App Home** or **Manage Distribution**.

---

## Long Description

Copy-paste for **App description** / **Long description** in Slack:

```
ShowStop Trend Spotter sends new trend notifications to your Slack channel. When a trend is created in ShowStop (e.g. a new viral format from TikTok or Instagram), this app posts a rich message to the channel you choose: trend name, type, video count, why it works, hook details, template, and links to top videos. Each team member installs the app once via OAuth and picks their channel; no manual webhook setup. Perfect for creative and social teams who want trending content alerts in Slack.
```

**Short version** (if Slack has a character limit):

```
Get ShowStop Trend Spotter alerts in Slack. New viral trends (TikTok/Instagram) are posted to your chosen channel with name, hook, template, and video links. Install once via OAuth and pick your channel.
```

---

## Installation landing page URL

Use this as the **Installation landing page URL** (where users go when they click “Add to Slack” or install the app):

**Production**

```
https://app.showstop.ai/slack-install
```

**Notes**

- The page explains what the Slack app does and walks users through: (1) Log in to ShowStop, (2) Click Add to Slack, (3) Choose channel, (4) Done.
- If the user is not logged in, they see a "Log in to ShowStop" button; after login they return to this page. See [Trend Spotter](https://app.showstop.ai/trend-spotter) for the main app.

- **Redirect URL** in Slack app settings must be: `https://app.showstop.ai/api/slack/callback`

**Development**

```
http://localhost:3000/slack-install
```

(Redirect URL: `http://localhost:5001/api/slack/callback` for backend; frontend runs on 3000.)
