let timerInterval = null;
let site = '—';

const $ = id => document.getElementById(id);

async function init() {
  // Parse blocked hostname from query string
  const params = new URLSearchParams(location.search);
  site = params.get('site') || '—';
  $('siteName').textContent = site;

  $('continueBtn').addEventListener('click', () => {
    window.location.href = `https://${site}`;
  });

  // Record the attempt in background
  await chrome.runtime.sendMessage({ type: 'RECORD_ATTEMPT' });

  // Fetch current state (attempt count now includes this one)
  const response = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  const { state, stats } = response;

  if (!state.isDNDActive) {
    // Session ended while page was loading — show neutral state
    $('sessionTime').textContent = '—';
    $('sessionLabel').textContent = '';
    $('attemptCount').textContent = '—';
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  $('attemptCount').textContent = stats.dailyAttempts?.[today] || 1;

  startTimer(state.sessionStart, state.sessionEnd);
}

function startTimer(start, end) {
  const update = () => {
    const now = Date.now();
    if (end) {
      const remaining = Math.max(0, end - now);
      $('sessionTime').textContent = fmt(remaining);
      $('sessionLabel').textContent = 'remaining';
      if (remaining === 0) showSessionEnded();
    } else {
      $('sessionTime').textContent = fmt(now - start);
      $('sessionLabel').textContent = 'elapsed';
    }
  };
  update();
  timerInterval = setInterval(update, 1000);
}

function stopTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
}

function showSessionEnded() {
  stopTimer();
  $('sessionTime').textContent = 'Done';
  $('sessionLabel').textContent = 'session complete';
  $('hint').classList.add('hidden');
  $('continueBtn').classList.remove('hidden');
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.state?.newValue?.isDNDActive === false) {
    showSessionEnded();
  }
});

function fmt(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(sec)}`;
  return `${m}:${pad(sec)}`;
}

const pad = n => String(n).padStart(2, '0');

async function loadTheme() {
  const data = await chrome.storage.sync.get('theme');
  if (data.theme === 'light') document.body.classList.add('light');
}

loadTheme();
init();
