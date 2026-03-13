# Flow State

A Chrome extension for deep work. Block distracting sites during focus sessions, track your streaks, and build the habit of uninterrupted work.

![Flow State](icons/icon128.png)

## Features

- **Focus sessions** — start timed or open-ended sessions that block your distraction sites
- **Beast Mode** — lock a session so it can't be ended early
- **Schedules** — recurring sessions that activate automatically at set times
- **Blocked page** — a clean redirect with your session timer when you try to visit a blocked site
- **Stats** — daily protected time, streaks, session completion rate, and a 7-day sparkline
- **Weekly email report** — opens a pre-filled Gmail compose with your weekly stats every Sunday at 8 AM
- **Dark / light mode** — persists across devices via Chrome sync
- **Cross-device sync** — session state and settings sync across Chrome profiles

## Installation

Flow State is not yet on the Chrome Web Store. Install it manually:

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** and select the `dnd-extension` folder
5. The Flow State icon appears in your toolbar

## Usage

### Starting a session
Click the extension icon → choose 30m, 1h, or a custom duration → **Start**. Or click **Just start** for an open-ended session.

### Blocking sites
Open **Settings → Blocked Sites** → add hostnames (e.g. `twitter.com`, `reddit.com`). Toggle individual sites on/off without removing them.

### Beast Mode
Enable the Beast Mode toggle before or during a session. Once active, the session cannot be ended early — you have to wait it out.

### Schedules
Set recurring focus blocks under **Settings → Schedules**. They fire automatically at the configured time and day(s).

### Weekly report
Go to **Settings → Settings tab** → add your email address → toggle the report on. Every Sunday at 8 AM it opens a pre-filled Gmail draft with your weekly stats. You can also trigger it immediately with **Send now**.

## Design

Built to match a personal dark-mode design system — DM Sans, monochromatic palette, tight spacing. Supports light mode via the toggle in the popup header.

## Tech

- Manifest V3
- `declarativeNetRequest` for site blocking
- `chrome.storage.sync` for cross-device settings and state
- `chrome.alarms` for scheduled sessions and weekly reports
- Vanilla JS ES modules, no build step, no dependencies

## Privacy

Flow State stores all data locally in your Chrome profile via `chrome.storage`. Nothing is sent to any server. The weekly email report opens a Gmail compose tab in your browser — no email is sent automatically.

## License

MIT
