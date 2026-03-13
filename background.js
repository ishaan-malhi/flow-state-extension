import { getSettings, saveState, getState, getStats, saveStats, todayStr } from './shared/storage.js';

// ─── Blocking ─────────────────────────────────────────────────────────────────

async function applyBlockingRules() {
  const settings = await getSettings();
  const blockedUrl = chrome.runtime.getURL('blocked/blocked.html');

  // Only block sites that are enabled
  const activeSites = settings.blockedSites
    .filter(s => s.enabled !== false)
    .map(s => s.hostname);

  const rules = activeSites.map((hostname, i) => ({
    id: i + 1,
    priority: 1,
    action: {
      type: 'redirect',
      redirect: { url: `${blockedUrl}?site=${encodeURIComponent(hostname)}` }
    },
    condition: {
      urlFilter: `||${hostname}^`,
      resourceTypes: ['main_frame']
    }
  }));

  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map(r => r.id),
    addRules: rules
  });
}

async function redirectExistingTabs() {
  const settings = await getSettings();
  const blockedHostnames = settings.blockedSites
    .filter(s => s.enabled !== false)
    .map(s => s.hostname);
  if (blockedHostnames.length === 0) return;

  const blockedUrl = chrome.runtime.getURL('blocked/blocked.html');
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith(blockedUrl)) continue;
    try {
      const hostname = new URL(tab.url).hostname.replace(/^www\./, '');
      const match = blockedHostnames.find(h => hostname === h || hostname.endsWith('.' + h));
      if (match) {
        await chrome.tabs.update(tab.id, {
          url: `${blockedUrl}?site=${encodeURIComponent(match)}`
        });
      }
    } catch { /* invalid URL, skip */ }
  }
}

async function activateDND(source, endTimestamp = null, beastMode = false) {
  await applyBlockingRules();
  await redirectExistingTabs();
  await saveState({
    isDNDActive: true,
    sessionStart: Date.now(),
    sessionEnd: endTimestamp,
    triggerSource: source,
    beastMode
  });
}

// isUserTriggered = true when called from manual STOP_DND (vs alarm/timer)
async function deactivateDND(isUserTriggered = false) {
  const state = await getState();
  if (!state.isDNDActive) return;

  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  if (existing.length > 0) {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map(r => r.id)
    });
  }

  if (state.sessionStart) {
    const elapsed = Math.floor((Date.now() - state.sessionStart) / 60000);
    const isEarly = isUserTriggered && state.sessionEnd && Date.now() < state.sessionEnd;
    if (elapsed > 0 || isEarly) await updateStats(elapsed, isEarly);
  }

  await saveState({
    isDNDActive: false,
    sessionStart: null,
    sessionEnd: null,
    triggerSource: null
  });
}

// ─── Stats ────────────────────────────────────────────────────────────────────

async function updateStats(minutesProtected, isEarly = false) {
  const stats = await getStats();
  const today = todayStr();

  stats.totalProtectedMinutes = (stats.totalProtectedMinutes || 0) + minutesProtected;
  stats.dailyMinutes[today] = (stats.dailyMinutes[today] || 0) + minutesProtected;

  if (isEarly) {
    stats.sessionsEndedEarly = (stats.sessionsEndedEarly || 0) + 1;
  } else {
    stats.sessionsCompleted = (stats.sessionsCompleted || 0) + 1;
  }

  if (stats.lastActiveDate === today) {
    // Already counted today — no streak change
  } else if (isYesterday(stats.lastActiveDate)) {
    stats.currentStreak = (stats.currentStreak || 0) + 1;
  } else {
    stats.currentStreak = 1;
  }

  if (stats.currentStreak > (stats.longestStreak || 0)) {
    stats.longestStreak = stats.currentStreak;
  }
  stats.lastActiveDate = today;

  await saveStats(stats);
}

function isYesterday(dateStr) {
  if (!dateStr) return false;
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return dateStr === yesterday.toISOString().slice(0, 10);
}

async function recordAttempt() {
  const stats = await getStats();
  const today = todayStr();
  stats.totalAttempts = (stats.totalAttempts || 0) + 1;
  stats.dailyAttempts[today] = (stats.dailyAttempts[today] || 0) + 1;
  await saveStats(stats);
}

// ─── Scheduling ───────────────────────────────────────────────────────────────

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function nextOccurrence(schedule) {
  const [h, m] = schedule.startTime.split(':').map(Number);
  const now = new Date();
  for (let i = 0; i < 8; i++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + i);
    candidate.setHours(h, m, 0, 0);
    const dayName = DAY_NAMES[candidate.getDay()];
    if (schedule.days.includes(dayName) && candidate > now) {
      return candidate.getTime();
    }
  }
  return null;
}

async function registerScheduleAlarms() {
  const settings = await getSettings();
  const allAlarms = await chrome.alarms.getAll();
  for (const alarm of allAlarms) {
    if (alarm.name.startsWith('schedule-')) await chrome.alarms.clear(alarm.name);
  }
  for (const schedule of settings.schedules) {
    if (!schedule.enabled) continue;
    const when = nextOccurrence(schedule);
    if (when) await chrome.alarms.create(`schedule-${schedule.id}-start`, { when });
  }
}

async function handleScheduleStart(scheduleId) {
  const settings = await getSettings();
  const schedule = settings.schedules.find(s => s.id === scheduleId);
  if (!schedule || !schedule.enabled) return;

  const endTimestamp = Date.now() + schedule.duration * 60 * 1000;
  await activateDND(scheduleId, endTimestamp, !!schedule.beastMode);
  await chrome.alarms.create(`schedule-${scheduleId}-end`, { when: endTimestamp });

  const nextStart = nextOccurrence(schedule);
  if (nextStart) await chrome.alarms.create(`schedule-${schedule.id}-start`, { when: nextStart });
}

// ─── Weekly Report ────────────────────────────────────────────────────────────

function nextSunday8AM() {
  const now = new Date();
  const d = new Date(now);
  const day = d.getDay();
  const daysUntilSunday = day === 0 ? 0 : 7 - day;
  d.setDate(d.getDate() + daysUntilSunday);
  d.setHours(8, 0, 0, 0);
  if (d <= now) d.setDate(d.getDate() + 7);
  return d.getTime();
}

async function setupWeeklyReport() {
  const settings = await getSettings();
  if (!settings.emailReportEnabled) {
    await chrome.alarms.clear('weekly-report');
    return;
  }
  const existing = await chrome.alarms.get('weekly-report');
  if (!existing) {
    await chrome.alarms.create('weekly-report', {
      when: nextSunday8AM(),
      periodInMinutes: 7 * 24 * 60
    });
  }
}

async function sendWeeklyReport() {
  const settings = await getSettings();
  if (!settings.emailReportEnabled) return;

  const stats = await getStats();
  const today = new Date();
  const dateStr = today.toLocaleDateString('en', { month: 'long', day: 'numeric', year: 'numeric' });

  const totalH = Math.floor((stats.totalProtectedMinutes || 0) / 60);
  const totalM = (stats.totalProtectedMinutes || 0) % 60;

  const lines = [
    `Flow State — Weekly Report`,
    `Week ending ${dateStr}`,
    '',
    `Current streak:       ${stats.currentStreak || 0} days`,
    `Longest streak:       ${stats.longestStreak || 0} days`,
    `Sessions completed:   ${stats.sessionsCompleted || 0}`,
    `Sessions ended early: ${stats.sessionsEndedEarly || 0}`,
    `Attempts blocked:     ${stats.totalAttempts || 0}`,
    `All-time protected:   ${totalH}h ${totalM}m`,
    '',
    'Last 7 days:',
  ];

  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const dayName = d.toLocaleDateString('en', { weekday: 'short' });
    const mins = stats.dailyMinutes?.[key] || 0;
    const blocked = stats.dailyAttempts?.[key] || 0;
    const bar = '█'.repeat(Math.min(Math.round(mins / 10), 12));
    lines.push(`  ${dayName}  ${bar || '·'}  ${mins}m protected, ${blocked} blocked`);
  }

  lines.push('');
  lines.push('Keep going.');

  const subject = `Flow State — Week ending ${dateStr}`;
  const body = lines.join('\n');
  const to = settings.reportEmail || '';
  const url = `https://mail.google.com/mail/?view=cm&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  await chrome.tabs.create({ url });
}

// ─── Alarm Listener ───────────────────────────────────────────────────────────

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name.startsWith('schedule-') && alarm.name.endsWith('-start')) {
    const id = alarm.name.slice('schedule-'.length, -'-start'.length);
    await handleScheduleStart(id);
  } else if (alarm.name.startsWith('schedule-') && alarm.name.endsWith('-end')) {
    await deactivateDND(false);
  } else if (alarm.name === 'session-end') {
    await deactivateDND(false);
  } else if (alarm.name === 'weekly-report') {
    await sendWeeklyReport();
  }
});

// ─── Cross-device sync ────────────────────────────────────────────────────────
// When another device changes DND state via chrome.storage.sync, apply or
// remove blocking rules on this device to match.

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'sync' || !changes.state) return;
  const newState = changes.state.newValue || {};
  const existing = await chrome.declarativeNetRequest.getDynamicRules();

  if (newState.isDNDActive && existing.length === 0) {
    // Another device activated DND — enforce here
    await applyBlockingRules();
    await redirectExistingTabs();
  } else if (!newState.isDNDActive && existing.length > 0) {
    // Another device deactivated DND — lift rules here
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: existing.map(r => r.id)
    });
  }
});

// ─── Message Listener ─────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleMessage(msg)
    .then(sendResponse)
    .catch(err => sendResponse({ error: err.message }));
  return true;
});

async function handleMessage(msg) {
  switch (msg.type) {
    case 'START_DND': {
      const endTime = msg.duration ? Date.now() + msg.duration * 60 * 1000 : null;
      await activateDND('manual', endTime);
      if (endTime) await chrome.alarms.create('session-end', { when: endTime });
      return { ok: true };
    }
    case 'STOP_DND': {
      const [settings, state] = await Promise.all([getSettings(), getState()]);
      if (settings.beastMode || state.beastMode) {
        return { ok: false, beastMode: true };
      }
      const earlyMs = (state.sessionEnd && Date.now() < state.sessionEnd)
        ? state.sessionEnd - Date.now()
        : 0;
      await chrome.alarms.clear('session-end');
      await deactivateDND(true);
      return { ok: true, earlyMs };
    }
    case 'RECORD_ATTEMPT': {
      await recordAttempt();
      return { ok: true };
    }
    case 'GET_STATE': {
      const [state, stats, settings] = await Promise.all([
        getState(), getStats(), getSettings()
      ]);
      return { state, stats, settings };
    }
    case 'REFRESH_RULES': {
      const state = await getState();
      if (state.isDNDActive) await applyBlockingRules();
      return { ok: true };
    }
    case 'REFRESH_SCHEDULES': {
      await registerScheduleAlarms();
      return { ok: true };
    }
    case 'REFRESH_REPORT_ALARM': {
      await setupWeeklyReport();
      return { ok: true };
    }
    case 'SEND_WEEKLY_REPORT': {
      await sendWeeklyReport();
      return { ok: true };
    }
    default:
      return { error: 'Unknown message type' };
  }
}

// ─── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  await registerScheduleAlarms();
  await setupWeeklyReport();

  const state = await getState();

  if (state.isDNDActive && state.sessionEnd && Date.now() > state.sessionEnd) {
    await deactivateDND(false);
    return;
  }

  if (state.isDNDActive) {
    await applyBlockingRules();
  }
}

chrome.runtime.onInstalled.addListener(init);
chrome.runtime.onStartup.addListener(init);
