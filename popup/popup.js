let timerInterval = null;
let currentState = { isDNDActive: false, sessionStart: null, sessionEnd: null, triggerSource: null };
let currentSettings = { beastMode: false, blockedSites: [], emailReportEnabled: true };
let cachedStats = null;
let selectedDuration = null; // null = open-ended, number = minutes, 'custom' = custom mode

const $ = id => document.getElementById(id);

// ─── Data ─────────────────────────────────────────────────────────────────────

async function load() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  currentState = response.state;
  currentSettings = response.settings;
  cachedStats = response.stats;
  renderState();
  renderStats(response.stats);
}

// ─── Render ───────────────────────────────────────────────────────────────────

function renderState() {
  const { isDNDActive, sessionStart, sessionEnd } = currentState;
  const beastMode = !!(currentState.beastMode || currentSettings.beastMode);

  stopTimer();

  // Inverted theme when active
  document.body.classList.toggle('active', isDNDActive);
  $('container').classList.toggle('active', isDNDActive);

  // Status dot + header text
  $('statusDot').classList.toggle('active', isDNDActive);
  $('statusText').textContent = isDNDActive ? 'Active' : 'Inactive';
  $('statusText').classList.toggle('active', isDNDActive);

  // Reset feedback
  $('noSitesMsg').classList.add('hidden');
  $('earlyMsg').classList.add('hidden');

  if (isDNDActive) {
    // ── Active state ──
    $('inactiveContent').classList.add('hidden');
    $('activeContent').classList.remove('hidden');

    if (beastMode) {
      $('ctaBtnText').textContent = 'Beast Mode Active';
      $('ctaBtn').disabled = true;
      $('ctaBtn').classList.remove('end');
    } else {
      $('ctaBtnText').textContent = 'End Session';
      $('ctaBtn').disabled = false;
      $('ctaBtn').classList.add('end');
    }

    // Beast toggle locked while beast session is live
    $('beastModeToggle').className = 'toggle-btn small' + (beastMode ? ' on' : '');
    $('beastModeToggle').disabled = beastMode;
    $('beastToggleRow').classList.toggle('on', beastMode);

    startTimer(sessionStart, sessionEnd);

  } else {
    // ── Inactive state ──
    $('activeContent').classList.add('hidden');
    $('inactiveContent').classList.remove('hidden');

    // Reset chip state
    selectedDuration = null;
    document.querySelectorAll('.chip').forEach(b => b.classList.remove('selected'));
    $('customInput').classList.add('hidden');
    $('flowDuration').textContent = '…';
    $('flowDuration').classList.remove('selected');

    $('ctaBtnText').textContent = 'Just start';
    $('ctaBtn').disabled = false;
    $('ctaBtn').classList.remove('end');

    // Beast toggle freely toggleable
    $('beastModeToggle').className = 'toggle-btn small' + (currentSettings.beastMode ? ' on' : '');
    $('beastModeToggle').disabled = false;
    $('beastToggleRow').classList.toggle('on', currentSettings.beastMode);
  }
}

function renderStats(stats) {
  const enabledCount = (currentSettings.blockedSites || [])
    .filter(s => s.enabled !== false).length;
  $('statSites').textContent = enabledCount;
  $('statStreak').textContent = stats.currentStreak || 0;
  updateLiveTime();
}

function updateLiveTime() {
  if (!cachedStats) return;
  const today = new Date().toISOString().slice(0, 10);
  const baseMins = cachedStats.dailyMinutes?.[today] || 0;
  const sessionMins = currentState.isDNDActive && currentState.sessionStart
    ? Math.floor((Date.now() - currentState.sessionStart) / 60000)
    : 0;
  const totalMins = baseMins + sessionMins;
  $('statTime').textContent = totalMins >= 60
    ? `${Math.floor(totalMins / 60)}h ${totalMins % 60}m`
    : `${totalMins}m`;
}

// ─── Timer ────────────────────────────────────────────────────────────────────

function startTimer(start, end) {
  const update = () => {
    const now = Date.now();
    if (end) {
      const remaining = Math.max(0, end - now);
      $('timer').textContent = fmt(remaining);
      $('timerSub').textContent = 'remaining';
      if (remaining === 0) { stopTimer(); load(); }
    } else {
      $('timer').textContent = fmt(now - start);
      $('timerSub').textContent = 'elapsed';
    }
    updateLiveTime();
  };
  update();
  timerInterval = setInterval(update, 1000);
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

function fmt(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(sec)}`;
  return `${m}:${pad(sec)}`;
}

const pad = n => String(n).padStart(2, '0');

// ─── Chip selection ───────────────────────────────────────────────────────────

document.querySelectorAll('.chip').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.chip').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');

    const d = btn.dataset.duration;
    $('flowDuration').classList.add('selected');

    if (d === 'custom') {
      selectedDuration = 'custom';
      $('customInput').classList.remove('hidden');
      $('customHours').focus();
      updateCustomHeading();
    } else {
      selectedDuration = parseInt(d, 10);
      $('customInput').classList.add('hidden');
      const label = selectedDuration >= 60
        ? `${selectedDuration / 60} hour`
        : `${selectedDuration} minutes`;
      $('flowDuration').textContent = label;
      const ctaLabel = selectedDuration >= 60
        ? `${selectedDuration / 60}h`
        : `${selectedDuration}m`;
      $('ctaBtnText').textContent = `Start ${ctaLabel}`;
    }
  });
});

function updateCustomHeading() {
  const hrs = parseInt($('customHours').value) || 0;
  const mins = parseInt($('customMins').value) || 0;
  const total = hrs * 60 + mins;
  if (total === 0) {
    $('flowDuration').textContent = '…';
    $('flowDuration').classList.remove('selected');
    $('ctaBtnText').textContent = 'Just start';
  } else {
    const parts = [];
    if (hrs > 0) parts.push(`${hrs}h`);
    if (mins > 0) parts.push(`${mins}m`);
    $('flowDuration').textContent = parts.join(' ');
    $('flowDuration').classList.add('selected');
    $('ctaBtnText').textContent = `Start ${parts.join(' ')}`;
  }
}

[$('customHours'), $('customMins')].forEach(el => {
  el.addEventListener('input', updateCustomHeading);
});

// ─── CTA ──────────────────────────────────────────────────────────────────────

$('ctaBtn').addEventListener('click', () => {
  if ($('ctaBtn').disabled) return;
  if (currentState.isDNDActive) {
    showFrictionModal();
  } else if (selectedDuration === 'custom') {
    const hrs = parseInt($('customHours').value) || 0;
    const mins = parseInt($('customMins').value) || 0;
    const total = hrs * 60 + mins;
    startSession(total > 0 ? total : null);
  } else {
    startSession(selectedDuration); // null = open-ended
  }
});

function showFeedback(text, ms = 3500) {
  $('noSitesMsg').textContent = text;
  $('noSitesMsg').classList.remove('hidden');
  setTimeout(() => $('noSitesMsg').classList.add('hidden'), ms);
}

async function startSession(duration) {
  // Beast mode with no time limit = no way out
  const beastActive = !!(currentState.beastMode || currentSettings.beastMode);
  if (duration === null && beastActive) {
    showFeedback('Beast Mode needs a time limit — pick 30m, 1h, or custom.');
    return;
  }

  const activeSites = (currentSettings.blockedSites || []).filter(s => s.enabled !== false);
  if (activeSites.length === 0) {
    showFeedback('No sites blocked yet — opening settings…');
    setTimeout(() => chrome.runtime.openOptionsPage(), 1500);
    return;
  }

  await chrome.runtime.sendMessage({ type: 'START_DND', duration });
  await load();
}

// ─── Beast Mode toggle ────────────────────────────────────────────────────────

$('beastModeToggle').addEventListener('click', async () => {
  if ($('beastModeToggle').disabled) return;

  const beastActive = !!(currentState.beastMode || currentSettings.beastMode);
  const turningOn = !beastActive;

  // Enabling Beast Mode on an open-ended session = no way to terminate
  if (turningOn && currentState.isDNDActive && !currentState.sessionEnd) {
    showFeedback('Beast Mode needs a time limit — end this session and restart with a duration.');
    return;
  }

  const data = await chrome.storage.sync.get('settings');
  const settings = { ...(data.settings || {}) };
  settings.beastMode = turningOn;
  await chrome.storage.sync.set({ settings });
  currentSettings = { ...currentSettings, beastMode: turningOn };
  renderState();
});

// ─── Friction Modal ───────────────────────────────────────────────────────────

function showFrictionModal() {
  const { sessionEnd, triggerSource } = currentState;
  const now = Date.now();
  let title, sub;

  if (sessionEnd && now < sessionEnd) {
    const mins = Math.ceil((sessionEnd - now) / 60000);
    title = triggerSource !== 'manual'
      ? `Scheduled session — ${mins}m remaining`
      : `${mins}m left in your session`;
    sub = triggerSource !== 'manual'
      ? 'Ending a scheduled session breaks your rhythm.'
      : 'You set this goal. Finishing it matters.';
  } else {
    title = 'End your session?';
    sub = 'Well done for staying in flow.';
  }

  $('modalTitle').textContent = title;
  $('modalSub').textContent = sub;
  $('frictionModal').classList.add('visible');
}

$('modalCancel').addEventListener('click', () => {
  $('frictionModal').classList.remove('visible');
});

$('modalConfirm').addEventListener('click', async () => {
  $('frictionModal').classList.remove('visible');
  await endSession();
});

async function endSession() {
  const result = await chrome.runtime.sendMessage({ type: 'STOP_DND' });
  if (result.beastMode) return;
  await load();
  if (result.earlyMs > 0) {
    const mins = Math.round(result.earlyMs / 60000);
    $('earlyMsg').textContent = `Ended ${mins}m early`;
    $('earlyMsg').classList.remove('hidden');
    setTimeout(() => $('earlyMsg').classList.add('hidden'), 4000);
  }
}

// ─── Footer: sites stat → open options ────────────────────────────────────────

$('sitesStat').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

// ─── Settings link ────────────────────────────────────────────────────────────

$('settingsBtn').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

// ─── Theme ────────────────────────────────────────────────────────────────────

async function loadTheme() {
  const data = await chrome.storage.sync.get('theme');
  if (data.theme === 'light') document.body.classList.add('light');
}

document.getElementById('themeToggle').addEventListener('click', async () => {
  const isLight = document.body.classList.toggle('light');
  await chrome.storage.sync.set({ theme: isLight ? 'light' : 'dark' });
});

// ─── Init ─────────────────────────────────────────────────────────────────────

loadTheme();
load();
