// blockedSites stored as [{ hostname: string, enabled: boolean }]
// Handles migration from legacy string[] format

const SETTINGS_DEFAULTS = {
  blockedSites: [],   // { hostname, enabled }[]
  schedules: [],
  beastMode: false,
  emailReportEnabled: true,
  reportEmail: ''
};

const STATE_DEFAULTS = {
  isDNDActive: false,
  sessionStart: null,
  sessionEnd: null,
  triggerSource: null,
  beastMode: false
};

const STATS_DEFAULTS = {
  totalProtectedMinutes: 0,
  currentStreak: 0,
  longestStreak: 0,
  lastActiveDate: null,
  totalAttempts: 0,
  sessionsCompleted: 0,
  sessionsEndedEarly: 0,
  dailyAttempts: {},
  dailyMinutes: {}
};

export async function getSettings() {
  const data = await chrome.storage.sync.get('settings');
  const settings = { ...SETTINGS_DEFAULTS, ...(data.settings || {}) };
  // Migrate legacy string[] blockedSites
  settings.blockedSites = normalizeSites(settings.blockedSites);
  return settings;
}

export async function saveSettings(settings) {
  await chrome.storage.sync.set({ settings });
}

export async function getState() {
  const data = await chrome.storage.sync.get('state');
  return { ...STATE_DEFAULTS, ...(data.state || {}) };
}

export async function saveState(state) {
  await chrome.storage.sync.set({ state });
}

export async function getStats() {
  const data = await chrome.storage.local.get('stats');
  return { ...STATS_DEFAULTS, ...(data.stats || {}) };
}

export async function saveStats(stats) {
  await chrome.storage.local.set({ stats });
}

export function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

// Convert legacy string entries to objects
export function normalizeSites(sites) {
  return (sites || []).map(s =>
    typeof s === 'string' ? { hostname: s, enabled: true } : s
  );
}
