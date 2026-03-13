// ─── Tab switching ────────────────────────────────────────────────────────────

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    tab.classList.add('active');
    document.getElementById(`panel-${tab.dataset.tab}`).classList.add('active');
    if (tab.dataset.tab === 'stats') loadStats();
    if (tab.dataset.tab === 'settings') loadSettingsPanel();
  });
});

// ─── Storage helpers ──────────────────────────────────────────────────────────

async function getSettings() {
  const data = await chrome.storage.sync.get('settings');
  const defaults = { blockedSites: [], schedules: [], beastMode: false, emailReportEnabled: true };
  const settings = { ...defaults, ...(data.settings || {}) };
  settings.blockedSites = settings.blockedSites.map(s =>
    typeof s === 'string' ? { hostname: s, enabled: true } : s
  );
  return settings;
}

async function saveSettings(settings) {
  await chrome.storage.sync.set({ settings });
}

async function getActiveState() {
  const response = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  return response; // { state, stats, settings }
}

// ─── Blocked Sites ────────────────────────────────────────────────────────────

async function loadSites() {
  const [settings, { state }] = await Promise.all([getSettings(), getActiveState()]);
  const sessionActive = state.isDNDActive;
  const beastActive = sessionActive && settings.beastMode;
  renderSites(settings.blockedSites, sessionActive, beastActive);
}

function renderSites(sites, sessionActive, beastActive) {
  // Show appropriate notice
  document.getElementById('sessionNotice').classList.toggle('hidden', !sessionActive || beastActive);
  document.getElementById('beastNotice').classList.toggle('hidden', !beastActive);

  const list = document.getElementById('siteList');
  list.innerHTML = '';

  if (sites.length === 0) {
    list.innerHTML = '<li style="padding:16px 0;color:#999;font-size:13px;font-weight:500;">No sites added yet.</li>';
    return;
  }

  sites.forEach(site => {
    const li = document.createElement('li');
    li.className = 'site-item';

    // Toggles disabled during beast mode session
    // Removes disabled during any active session
    const toggleDisabled = beastActive ? 'disabled' : '';
    const removeDisabled = sessionActive ? 'disabled' : '';

    li.innerHTML = `
      <div class="site-left">
        <button class="toggle-btn ${site.enabled ? 'on' : ''}" data-hostname="${site.hostname}"
          title="${site.enabled ? 'Disable' : 'Enable'}" ${toggleDisabled}></button>
        <span class="site-hostname ${site.enabled ? '' : 'disabled'}">${site.hostname}</span>
      </div>
      <div class="site-actions">
        <button class="remove-btn" data-hostname="${site.hostname}" ${removeDisabled}>Remove</button>
      </div>
    `;
    list.appendChild(li);
  });
}

document.getElementById('addSiteBtn').addEventListener('click', async () => {
  const input = document.getElementById('siteInput');
  const raw = input.value.trim().toLowerCase();
  if (!raw) return;
  const hostname = raw
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
  if (!hostname) return;

  const settings = await getSettings();
  if (!settings.blockedSites.find(s => s.hostname === hostname)) {
    settings.blockedSites.push({ hostname, enabled: true });
    await saveSettings(settings);
    await chrome.runtime.sendMessage({ type: 'REFRESH_RULES' });
  }
  input.value = '';
  await loadSites();
});

document.getElementById('siteInput').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('addSiteBtn').click();
});

document.getElementById('siteList').addEventListener('click', async e => {
  if (e.target.disabled) return;
  const settings = await getSettings();
  const { state } = await getActiveState();
  const sessionActive = state.isDNDActive;
  const beastActive = sessionActive && settings.beastMode;

  if (e.target.matches('.remove-btn') && !sessionActive) {
    const hostname = e.target.dataset.hostname;
    settings.blockedSites = settings.blockedSites.filter(s => s.hostname !== hostname);
    await saveSettings(settings);
    await chrome.runtime.sendMessage({ type: 'REFRESH_RULES' });
    renderSites(settings.blockedSites, sessionActive, beastActive);

  } else if (e.target.matches('.toggle-btn') && !beastActive) {
    const hostname = e.target.dataset.hostname;
    const site = settings.blockedSites.find(s => s.hostname === hostname);
    if (site) {
      site.enabled = !site.enabled;
      await saveSettings(settings);
      await chrome.runtime.sendMessage({ type: 'REFRESH_RULES' });
      renderSites(settings.blockedSites, sessionActive, beastActive);
    }
  }
});

// ─── Schedules ────────────────────────────────────────────────────────────────

async function loadSchedules() {
  const settings = await getSettings();
  renderSchedules(settings.schedules);
}

function renderSchedules(schedules) {
  const list = document.getElementById('scheduleList');
  list.innerHTML = '';
  if (schedules.length === 0) {
    list.innerHTML = '<li style="padding:16px 0;color:#999;font-size:13px;font-weight:500;">No schedules yet.</li>';
    return;
  }
  schedules.forEach(sched => {
    const li = document.createElement('li');
    li.className = 'schedule-item';
    const daysStr = sched.days.map(d => d.charAt(0).toUpperCase() + d.slice(1)).join(', ');
    const h = Math.floor(sched.duration / 60);
    const m = sched.duration % 60;
    const durStr = h > 0 ? `${h}h${m > 0 ? ` ${m}m` : ''}` : `${m}m`;
    const beastTag = sched.beastMode ? ' · 💪 Beast' : '';
    li.innerHTML = `
      <div class="schedule-info">
        <div class="schedule-label">${sched.label || 'Focus Session'}</div>
        <div class="schedule-meta">${sched.startTime} · ${durStr} · ${daysStr}${beastTag}</div>
      </div>
      <div class="schedule-actions">
        <button class="toggle-btn ${sched.enabled ? 'on' : ''}" data-id="${sched.id}"></button>
        <button class="remove-btn" data-id="${sched.id}">Remove</button>
      </div>
    `;
    list.appendChild(li);
  });
}

document.getElementById('addScheduleBtn').addEventListener('click', () => {
  document.getElementById('scheduleForm').classList.add('visible');
});

document.getElementById('cancelSchedule').addEventListener('click', () => {
  document.getElementById('scheduleForm').classList.remove('visible');
  resetScheduleForm();
});

function resetScheduleForm() {
  document.getElementById('schedLabel').value = '';
  document.getElementById('schedStart').value = '';
  document.getElementById('schedDuration').value = '';
  document.querySelectorAll('.day-check input').forEach(cb => cb.checked = false);
  document.getElementById('schedBeastMode').checked = false;
}

document.getElementById('saveSchedule').addEventListener('click', async () => {
  const label = document.getElementById('schedLabel').value.trim();
  const startTime = document.getElementById('schedStart').value;
  const duration = parseInt(document.getElementById('schedDuration').value, 10);
  const days = [...document.querySelectorAll('.day-check input:checked')].map(cb => cb.value);
  const beastMode = document.getElementById('schedBeastMode').checked;

  if (!startTime || !duration || days.length === 0) {
    alert('Please set a start time, duration, and select at least one day.');
    return;
  }

  const settings = await getSettings();
  settings.schedules.push({
    id: Date.now().toString(),
    label: label || 'Focus Session',
    startTime,
    duration,
    days,
    enabled: true,
    beastMode
  });
  await saveSettings(settings);
  await chrome.runtime.sendMessage({ type: 'REFRESH_SCHEDULES' });
  document.getElementById('scheduleForm').classList.remove('visible');
  resetScheduleForm();
  renderSchedules(settings.schedules);
});

document.getElementById('scheduleList').addEventListener('click', async e => {
  const settings = await getSettings();
  if (e.target.matches('.remove-btn')) {
    const id = e.target.dataset.id;
    settings.schedules = settings.schedules.filter(s => s.id !== id);
    await saveSettings(settings);
    await chrome.runtime.sendMessage({ type: 'REFRESH_SCHEDULES' });
    renderSchedules(settings.schedules);
  } else if (e.target.matches('.toggle-btn')) {
    const id = e.target.dataset.id;
    const sched = settings.schedules.find(s => s.id === id);
    if (sched) {
      sched.enabled = !sched.enabled;
      await saveSettings(settings);
      await chrome.runtime.sendMessage({ type: 'REFRESH_SCHEDULES' });
      renderSchedules(settings.schedules);
    }
  }
});

// ─── Stats ────────────────────────────────────────────────────────────────────

async function loadStats() {
  const data = await chrome.storage.local.get('stats');
  const stats = {
    totalProtectedMinutes: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalAttempts: 0,
    sessionsCompleted: 0,
    sessionsEndedEarly: 0,
    dailyMinutes: {},
    ...(data.stats || {})
  };

  document.getElementById('statsStreak').textContent = stats.currentStreak;
  document.getElementById('statsLongest').textContent = stats.longestStreak;
  document.getElementById('statsAttempts').textContent = stats.totalAttempts;
  document.getElementById('statsCompleted').textContent = stats.sessionsCompleted;
  document.getElementById('statsEarly').textContent = stats.sessionsEndedEarly;
  document.getElementById('statsTotalHours').textContent =
    `${(stats.totalProtectedMinutes / 60).toFixed(1)}h`;

  renderSparkline(stats.dailyMinutes);
}

function renderSparkline(dailyMinutes) {
  const container = document.getElementById('sparkline');
  container.innerHTML = '';
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    days.push({
      label: d.toLocaleDateString('en', { weekday: 'short' }).slice(0, 1),
      mins: dailyMinutes[key] || 0
    });
  }
  const max = Math.max(...days.map(d => d.mins), 1);
  days.forEach(({ label, mins }) => {
    const wrap = document.createElement('div');
    wrap.className = 'spark-bar-wrap';
    const bar = document.createElement('div');
    bar.className = 'spark-bar';
    bar.style.height = `${mins > 0 ? Math.max((mins / max) * 64, 6) : 3}px`;
    bar.title = mins > 0 ? `${mins}m` : 'No session';
    const lbl = document.createElement('span');
    lbl.className = 'spark-label';
    lbl.textContent = label;
    wrap.appendChild(bar);
    wrap.appendChild(lbl);
    container.appendChild(wrap);
  });
}

// ─── Settings panel (email report only) ──────────────────────────────────────

async function loadSettingsPanel() {
  const settings = await getSettings();
  document.getElementById('emailReportToggle').className =
    'toggle-btn' + (settings.emailReportEnabled ? ' on' : '');
  document.getElementById('reportEmailInput').value = settings.reportEmail || '';
}

document.getElementById('reportEmailInput').addEventListener('change', async (e) => {
  const settings = await getSettings();
  settings.reportEmail = e.target.value.trim();
  await saveSettings(settings);
});

document.getElementById('emailReportToggle').addEventListener('click', async () => {
  const settings = await getSettings();
  settings.emailReportEnabled = !settings.emailReportEnabled;
  await saveSettings(settings);
  await chrome.runtime.sendMessage({ type: 'REFRESH_REPORT_ALARM' });
  loadSettingsPanel();
});

document.getElementById('sendReportNow').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'SEND_WEEKLY_REPORT' });
});

// ─── Theme ────────────────────────────────────────────────────────────────────

async function loadTheme() {
  const data = await chrome.storage.sync.get('theme');
  if (data.theme === 'light') document.body.classList.add('light');
}

// ─── Init ─────────────────────────────────────────────────────────────────────

loadTheme();
loadSites();
loadSchedules();
