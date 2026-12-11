const TIMELIST = [
  { fig: '①', start: '11:05', end: '11:50' },
  { fig: '②', start: '11:55', end: '12:40' },
  { fig: '③', start: '12:45', end: '13:30' },
  { fig: '④', start: '13:35', end: '14:20' },
  { fig: '⑤', start: '14:25', end: '15:10' },
  { fig: '⑥', start: '15:15', end: '16:00' },
  { fig: '⑦', start: '16:05', end: '16:50' },
  { fig: '⑧', start: '16:55', end: '17:40' },
  { fig: '⑨', start: '17:45', end: '18:30' },
  { fig: '⑩', start: '18:35', end: '19:20' },
  { fig: '⑪', start: '19:25', end: '20:10' },
  { fig: '⑫', start: '20:15', end: '21:00' },
  { fig: '⑬', start: '21:05', end: '21:50' },
];

const SETTINGS_URL = '/api/settings';
const AUTO_SHUTDOWN_STORAGE_KEY = 'training-signage-auto-shutdown';
const AUTO_SHUTDOWN_HOUR = 22;
const AUTO_SHUTDOWN_MINUTE = 30;
const AUTO_SHUTDOWN_TIME_LABEL = `${String(AUTO_SHUTDOWN_HOUR).padStart(2, '0')}:${String(AUTO_SHUTDOWN_MINUTE).padStart(2, '0')}`;
let countdownEvents = [];
let countdownProfiles = [];
let activeProfileId = '';
let editingProfiles = [];
let editingProfileId = '';
let wakeLock = null;
let signageActive = false;
let autoShutdownEnabled = true;
let autoShutdownDeadline = null;
let autoShutdownTimer = null;
let autoShutdownPreferenceLoadError = false;
let mascotPressTimer = null;
let settingsPassword = '';

function init() {
  document
    .getElementById('startSignage')
    .addEventListener('click', startSignage);
  document
    .getElementById('startCountdownSignage')
    .addEventListener('click', () => startSignage('countdown'));
  const mascot = document.querySelector('.netzyouicon');
  mascot.addEventListener('pointerdown', startMascotPressTimer);
  mascot.addEventListener('pointerup', clearMascotPressTimer);
  mascot.addEventListener('pointercancel', clearMascotPressTimer);
  mascot.addEventListener('pointerleave', clearMascotPressTimer);
  mascot.addEventListener('dblclick', (event) => {
    event.preventDefault();
    returnToHome();
  });
  mascot.addEventListener('contextmenu', (event) => event.preventDefault());
  document
    .getElementById('openSettings')
    .addEventListener('click', openSettings);
  const settingsModal = document.getElementById('settingsModal');
  settingsModal.addEventListener('click', (event) => {
    if (event.target === settingsModal) closeSettingsModal();
  });
  settingsModal.addEventListener('keydown', handleSettingsModalKeydown);
  document
    .getElementById('settingsAuthForm')
    .addEventListener('submit', authorizeSettings);
  document
    .getElementById('cancelSettingsAuth')
    .addEventListener('click', closeSettingsModal);
  document
    .getElementById('closeSettings')
    .addEventListener('click', closeSettings);
  document
    .getElementById('settingsForm')
    .addEventListener('submit', saveSettings);
  document
    .getElementById('profileSelect')
    .addEventListener('change', selectProfile);
  document.getElementById('addProfile').addEventListener('click', addProfile);
  document
    .getElementById('deleteProfile')
    .addEventListener('click', deleteProfile);
  document
    .getElementById('nightlyShutdownEnabled')
    .addEventListener('change', updateAutoShutdownPreference);
  window.addEventListener('storage', handleAutoShutdownStorageChange);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkAutoShutdown(new Date());
  });
  loadAutoShutdownPreference();
  renderList();
  updateThemeColors();
  refreshTime();
  loadSettings();

  setInterval(refreshTime, 1000);
  setInterval(updateThemeColors, 60000);

  registSW();
}

function refreshTime() {
  const now = new Date();

  // 時刻フォーマット (HH:mm)
  const currentTime =
    now.getHours().toString().padStart(2, '0') +
    ':' +
    now.getMinutes().toString().padStart(2, '0');

  updateDateTime(now, currentTime);

  // 時間割のハイライトと残り時間計算
  let currentRestTime = 0;
  document.querySelectorAll('.timetable_item').forEach((el, index) => {
    el.classList.remove('colorpencil');
    const item = TIMELIST[index];

    if (
      timeDiff(currentTime, item.start) >= 0 &&
      timeDiff(currentTime, item.end) < 0
    ) {
      el.classList.add('colorpencil');
      currentRestTime = timeDiff(item.end, currentTime) / (1000 * 60);
    }
  });

  updateCountdowns();
  updateBalloonComment(currentRestTime);
  checkAutoShutdown(now);
}

function renderCountdowns() {
  const container = document.querySelector('.body_note');
  container.replaceChildren();
  document
    .getElementById('signageScreen')
    .style.setProperty(
      '--countdown-count',
      Math.max(countdownEvents.length, 1),
    );

  if (countdownEvents.length === 0) {
    const emptyMessage = document.createElement('p');
    emptyMessage.className = 'countdown-empty';
    emptyMessage.innerText = '設定画面からカウントダウンを登録してください。';
    container.appendChild(emptyMessage);
    return;
  }

  countdownEvents.forEach(({ name }, index) => {
    const item = document.createElement('div');
    item.className = 'countdown_item';
    item.id = `countdown-item-${index}`;

    const labelEl = document.createElement('span');
    labelEl.className = 'countdown_label';
    labelEl.innerText = name;

    const valueEl = document.createElement('span');
    valueEl.className = 'countdown_value';

    const numberEl = document.createElement('span');
    numberEl.className = 'countdown_number';
    numberEl.id = `countdown-${index}`;

    const unitEl = document.createElement('span');
    unitEl.className = 'countdown_unit';
    unitEl.innerText = '日';

    valueEl.append(numberEl, unitEl);
    item.append(labelEl, valueEl);
    container.appendChild(item);
  });

  updateCountdowns();
}

async function loadSettings() {
  const status = document.getElementById('homeStatus');

  try {
    const response = await fetch(SETTINGS_URL, { cache: 'no-store' });
    if (!response.ok)
      throw new Error(`設定の読み込みに失敗しました (${response.status})`);
    const data = await response.json();
    applySettingsData(data);
    renderCountdowns();
    populateSettingsForm();
    setStatus(status, '設定を読み込みました。', false);
  } catch (error) {
    console.error('Settings load failed:', error);
    setStatus(
      status,
      '設定を読み込めません。Netlifyへの接続を確認してください。',
      true,
    );
  }
}

function normalizeEvents(events) {
  if (!Array.isArray(events)) return [];

  return events
    .slice(0, 3)
    .map((event) => {
      const date =
        typeof event?.date === 'string'
          ? event.date
          : typeof event?.dateTime === 'string'
            ? event.dateTime.slice(0, 10)
            : '';
      return { event, date };
    })
    .filter(
      ({ event, date }) =>
        event &&
        typeof event.name === 'string' &&
        event.name.trim() &&
        isValidDate(date),
    )
    .map(({ event, date }) => ({ name: event.name.trim(), date }));
}

function isValidDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;

  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 2000 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function applySettingsData(data) {
  if (Array.isArray(data.profiles) && data.profiles.length > 0) {
    countdownProfiles = data.profiles
      .filter(
        (profile) =>
          profile &&
          typeof profile.id === 'string' &&
          typeof profile.name === 'string',
      )
      .map((profile) => ({
        id: profile.id,
        name: profile.name.trim(),
        events: normalizeEvents(profile.events),
      }));
    activeProfileId = data.activeProfileId;
  } else {
    countdownProfiles = [
      {
        id: 'default',
        name: '標準',
        events: normalizeEvents(data.events),
      },
    ];
    activeProfileId = 'default';
  }

  if (!countdownProfiles.length) {
    countdownProfiles = [{ id: 'default', name: '標準', events: [] }];
  }
  if (!countdownProfiles.some((profile) => profile.id === activeProfileId)) {
    activeProfileId = countdownProfiles[0].id;
  }
  countdownEvents =
    countdownProfiles.find((profile) => profile.id === activeProfileId)
      ?.events ?? [];
  beginSettingsEdit();
}

function beginSettingsEdit() {
  editingProfiles = countdownProfiles.map((profile) => ({
    ...profile,
    events: profile.events.map((item) => ({ ...item })),
  }));
  editingProfileId = activeProfileId;
}

function populateSettingsForm() {
  const profileSelect = document.getElementById('profileSelect');
  profileSelect.replaceChildren();
  editingProfiles.forEach((profile) => {
    const option = document.createElement('option');
    option.value = profile.id;
    option.innerText = profile.name || '名称未設定';
    profileSelect.appendChild(option);
  });
  profileSelect.value = editingProfileId;
  document.getElementById('deleteProfile').disabled =
    editingProfiles.length <= 1;
  document.getElementById('profileName').value =
    editingProfiles.find((profile) => profile.id === editingProfileId)?.name ??
    '';
  for (let index = 0; index < 3; index += 1) {
    const event = editingProfiles.find(
      (profile) => profile.id === editingProfileId,
    )?.events[index];
    document.getElementById(`eventName${index + 1}`).value = event?.name ?? '';
    document.getElementById(`eventDate${index + 1}`).value =
      event?.date ?? '';
  }
}

function captureCurrentProfile() {
  const profile = editingProfiles.find((item) => item.id === editingProfileId);
  if (!profile) return;

  profile.name = document.getElementById('profileName').value.trim();
  profile.events = [];
  for (let index = 1; index <= 3; index += 1) {
    const name = document.getElementById(`eventName${index}`).value.trim();
    const date = document.getElementById(`eventDate${index}`).value;
    if (name || date) profile.events.push({ name, date });
  }
}

function selectProfile(event) {
  captureCurrentProfile();
  editingProfileId = event.target.value;
  populateSettingsForm();
  if (autoShutdownPreferenceLoadError) {
    setStatus(
      document.getElementById('settingsStatus'),
      'この端末の自動停止設定を読み込めませんでした。ブラウザーの保存領域を確認してください。',
      true,
    );
  } else {
    document.getElementById('settingsStatus').innerText = '';
  }
}

function addProfile() {
  captureCurrentProfile();
  const status = document.getElementById('settingsStatus');
  if (editingProfiles.length >= 20) {
    setStatus(status, 'プロファイルは20件まで登録できます。', true);
    return;
  }

  const profile = {
    id: crypto.randomUUID(),
    name: '新しい地区',
    events: [],
  };
  editingProfiles.push(profile);
  editingProfileId = profile.id;
  populateSettingsForm();
  document.getElementById('profileName').focus();
  setStatus(status, 'プロファイルを追加しました。保存してください。', false);
}

function deleteProfile() {
  if (editingProfiles.length <= 1) return;
  const profile = editingProfiles.find((item) => item.id === editingProfileId);
  if (!profile || !window.confirm(`「${profile.name}」を削除しますか？`)) {
    return;
  }

  editingProfiles = editingProfiles.filter(
    (item) => item.id !== editingProfileId,
  );
  editingProfileId = editingProfiles[0].id;
  populateSettingsForm();
  setStatus(
    document.getElementById('settingsStatus'),
    'プロファイルを削除しました。保存してください。',
    false,
  );
}

function openSettings() {
  closeSettingsAuth();
  document.getElementById('settingsPanel').classList.add('hidden');
  const modal = document.getElementById('settingsModal');
  modal.setAttribute('aria-labelledby', 'settingsAuthTitle');
  modal.classList.remove('hidden');
  document.getElementById('nightlyShutdownEnabled').checked =
    autoShutdownEnabled;
  if (autoShutdownPreferenceLoadError) {
    setStatus(
      document.getElementById('settingsStatus'),
      'この端末の自動停止設定を読み込めませんでした。ブラウザーの保存領域を確認してください。',
      true,
    );
  }
  document.getElementById('settingsAuthPanel').classList.remove('hidden');
  document.getElementById('settingsAuthPassword').focus();
}

function loadAutoShutdownPreference() {
  try {
    autoShutdownEnabled =
      localStorage.getItem(AUTO_SHUTDOWN_STORAGE_KEY) !== 'false';
  } catch (error) {
    console.error('Auto-shutdown preference load failed:', error);
    autoShutdownEnabled = true;
    autoShutdownPreferenceLoadError = true;
  }
}

function updateAutoShutdownPreference(event) {
  const enabled = event.target.checked;
  try {
    localStorage.setItem(AUTO_SHUTDOWN_STORAGE_KEY, String(enabled));
  } catch (error) {
    console.error('Auto-shutdown preference save failed:', error);
    event.target.checked = autoShutdownEnabled;
    setStatus(
      document.getElementById('settingsStatus'),
      'この端末に設定を保存できませんでした。ブラウザーの保存領域を確認してください。',
      true,
    );
    return;
  }

  autoShutdownEnabled = enabled;
  autoShutdownPreferenceLoadError = false;
  setStatus(
    document.getElementById('settingsStatus'),
    enabled
      ? `${AUTO_SHUTDOWN_TIME_LABEL}の自動停止をONにしました（この端末に保存）。`
      : `${AUTO_SHUTDOWN_TIME_LABEL}の自動停止をOFFにしました（この端末に保存）。`,
    false,
  );
}

function handleAutoShutdownStorageChange(event) {
  if (event.key !== AUTO_SHUTDOWN_STORAGE_KEY) return;
  autoShutdownEnabled = event.newValue !== 'false';
  const toggle = document.getElementById('nightlyShutdownEnabled');
  if (toggle) toggle.checked = autoShutdownEnabled;
  if (autoShutdownEnabled) {
    scheduleAutoShutdown(new Date());
  } else {
    clearAutoShutdownTimer();
  }
}

function clearAutoShutdownTimer() {
  if (autoShutdownTimer !== null) {
    clearTimeout(autoShutdownTimer);
    autoShutdownTimer = null;
  }
  autoShutdownDeadline = null;
}

function isAfterAutoShutdownTime(now) {
  return (
    now.getHours() > AUTO_SHUTDOWN_HOUR ||
    (now.getHours() === AUTO_SHUTDOWN_HOUR &&
      now.getMinutes() >= AUTO_SHUTDOWN_MINUTE)
  );
}

function scheduleAutoShutdown(now) {
  clearAutoShutdownTimer();
  if (!autoShutdownEnabled || !signageActive) return;

  const deadline = new Date(now);
  deadline.setHours(AUTO_SHUTDOWN_HOUR, AUTO_SHUTDOWN_MINUTE, 0, 0);
  autoShutdownDeadline = deadline;
  if (deadline <= now) {
    checkAutoShutdown(now);
    return;
  }

  autoShutdownTimer = setTimeout(
    () => checkAutoShutdown(new Date()),
    deadline.getTime() - now.getTime(),
  );
}

function checkAutoShutdown(now) {
  if (!autoShutdownEnabled || !signageActive || !autoShutdownDeadline) return;
  if (now < autoShutdownDeadline) return;

  returnToHome(
    `${AUTO_SHUTDOWN_TIME_LABEL}を過ぎたためトップ画面に戻りました。画面は端末のスリープ設定に従って消灯します。`,
  );
}

async function authorizeSettings(event) {
  event.preventDefault();
  const passwordInput = document.getElementById('settingsAuthPassword');
  const status = document.getElementById('settingsAuthStatus');
  const submitButton = document.querySelector(
    '#settingsAuthForm button[type="submit"]',
  );
  const password = passwordInput.value;
  submitButton.disabled = true;
  setStatus(status, 'パスワードを確認しています…', false);

  try {
    const response = await fetch(SETTINGS_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${password}` },
    });

    if (response.status === 401) {
      setStatus(status, 'パスワードが正しくありません。', true);
      return;
    }
    if (!response.ok) {
      throw new Error(`パスワードの確認に失敗しました (${response.status})`);
    }

    settingsPassword = password;
    passwordInput.value = '';
    document.getElementById('settingsAuthPanel').classList.add('hidden');
    beginSettingsEdit();
    populateSettingsForm();
    document.getElementById('settingsStatus').innerText = '';
    document.getElementById('settingsPanel').classList.remove('hidden');
    document
      .getElementById('settingsModal')
      .setAttribute('aria-labelledby', 'settingsTitle');
    document.getElementById('profileName').focus();
  } catch (error) {
    console.error('Settings authorization failed:', error);
    setStatus(
      status,
      error.message || 'パスワードを確認できませんでした。',
      true,
    );
  } finally {
    submitButton.disabled = false;
  }
}

function closeSettingsAuth() {
  document.getElementById('settingsAuthPanel').classList.add('hidden');
  document.getElementById('settingsAuthPassword').value = '';
  setStatus(document.getElementById('settingsAuthStatus'), '', false);
}

function closeSettings() {
  closeSettingsModal();
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.add('hidden');
  closeSettingsAuth();
  document.getElementById('settingsPanel').classList.add('hidden');
  settingsPassword = '';
  document.getElementById('openSettings').focus();
}

function handleSettingsModalKeydown(event) {
  const modal = document.getElementById('settingsModal');
  if (event.key === 'Escape') {
    closeSettingsModal();
    return;
  }
  if (event.key !== 'Tab') return;

  const focusableElements = Array.from(
    modal.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => !element.closest('.hidden'));
  if (focusableElements.length === 0) {
    event.preventDefault();
    return;
  }

  const first = focusableElements[0];
  const last = focusableElements[focusableElements.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

async function saveSettings(event) {
  event.preventDefault();
  const status = document.getElementById('settingsStatus');
  captureCurrentProfile();
  if (
    !editingProfiles.length ||
    !editingProfiles.some((profile) => profile.id === editingProfileId)
  ) {
    setStatus(status, '保存するプロファイルを選択してください。', true);
    return;
  }

  const profiles = [];
  for (const profile of editingProfiles) {
    const name = profile.name.trim();
    if (!name || name.length > 80) {
      setStatus(
        status,
        'すべてのプロファイル名を1〜80文字で入力してください。',
        true,
      );
      return;
    }

    const events = [];
    for (const item of profile.events) {
      if (!item.name && !item.date) continue;
      if (!item.name || !item.date) {
        setStatus(
          status,
          `「${name}」のテスト名と日付を両方入力してください。`,
          true,
        );
        return;
      }
      events.push(item);
    }
    profiles.push({ id: profile.id, name, events });
  }

  const password = settingsPassword;
  const saveButton = document.querySelector(
    '#settingsForm button[type="submit"]',
  );
  saveButton.disabled = true;
  setStatus(status, '保存しています…', false);

  try {
    const response = await fetch(SETTINGS_URL, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${password}`,
      },
      body: JSON.stringify({
        profiles,
        activeProfileId: editingProfileId,
      }),
    });

    if (response.status === 401) {
      throw new Error('管理用パスワードが正しくありません。');
    }
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(
        result.error || `保存に失敗しました (${response.status})`,
      );
    }

    const result = await response.json();
    applySettingsData(result);
    renderCountdowns();
    populateSettingsForm();
    closeSettings();
    setStatus(
      document.getElementById('homeStatus'),
      '設定を保存しました。',
      false,
    );
  } catch (error) {
    console.error('Settings save failed:', error);
    setStatus(status, error.message || '設定を保存できませんでした。', true);
  } finally {
    saveButton.disabled = false;
  }
}

function setStatus(element, message, isError) {
  element.innerText = message;
  element.classList.toggle('error', isError);
}

function renderList() {
  const container = document.querySelector('.timeline_wrap');
  const tlTable = document.createElement('div');
  tlTable.className = 'timetable';

  TIMELIST.forEach((item, index) => {
    const itemEl = document.createElement('div');
    itemEl.className = 'timetable_item';
    itemEl.setAttribute('num', index);
    itemEl.innerHTML = `<span>${item.fig}</span><span class="fg-10 textcenter">${item.start}～${item.end}</span>`;
    tlTable.appendChild(itemEl);
  });
  container.appendChild(tlTable);
}

function updateDateTime(now, currentTime) {
  // 日付・曜日取得
  const month = now.getMonth() + 1;
  const date = now.getDate();
  const dayEn = now.toLocaleDateString('en-US', { weekday: 'short' }); // Sun, Mon...

  // DOM更新
  document.querySelector('.today_month').innerText = month;
  document.querySelector('.today_date').innerText = date;
  const dayEl = document.querySelector('.today_day');
  dayEl.innerText = dayEn;

  // 曜日スタイル変更
  dayEl.classList.remove('lazred', 'lazuli');
  if (dayEn === 'Sun') dayEl.classList.add('lazred');
  if (dayEn === 'Sat') dayEl.classList.add('lazuli');

  document.querySelector('.time_inner').innerText = currentTime;
}

function updateCountdowns() {
  const now = new Date();
  const countdownLayout = document
    .getElementById('signageScreen')
    .classList.contains('countdown-layout');

  const todayDay = Date.UTC(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ) / (1000 * 60 * 60 * 24);

  countdownEvents.forEach(({ date }, index) => {
    const [year, month, day] = date.split('-').map(Number);
    const targetDay =
      Date.UTC(year, month - 1, day) / (1000 * 60 * 60 * 24);
    const diffDays = targetDay - todayDay;
    const item = document.getElementById(`countdown-item-${index}`);
    const number = document.getElementById(`countdown-${index}`);
    if (!item || !number) return;

    item.classList.toggle('unshown', diffDays <= 0 && !countdownLayout);
    number.innerText = Math.max(diffDays, 0);
  });
}

function updateBalloonComment(resttime) {
  let comment = 'お疲れ様！次も頑張ろう';
  if (resttime > 25) comment = 'さあ頑張ろう！';
  else if (resttime > 5) comment = 'あと半分！';
  else if (resttime > 0) comment = '残り５分 あと少し！';

  document.querySelector('.baloon').innerText = comment;
}

function timeDiff(time1, time2) {
  const [h1, m1] = time1.split(':').map(Number);
  const [h2, m2] = time2.split(':').map(Number);
  const d1 = new Date().setHours(h1, m1, 0, 0);
  const d2 = new Date().setHours(h2, m2, 0, 0);
  return d1 - d2;
}

function updateThemeColors() {
  const now = new Date();
  const month = now.getMonth() + 1;
  const hour = now.getHours();
  const body = document.body;

  // クラスの一括リセット
  body.classList.remove(
    'season-spring',
    'season-summer',
    'season-autumn',
    'season-winter',
    'time-morning',
    'time-day',
    'time-night',
  );

  // 季節
  if (month >= 3 && month <= 5) body.classList.add('season-spring');
  else if (month >= 6 && month <= 8) body.classList.add('season-summer');
  else if (month >= 9 && month <= 11) body.classList.add('season-autumn');
  else body.classList.add('season-winter');

  // 時間帯
  if (hour >= 6 && hour <= 11) body.classList.add('time-morning');
  else if (hour >= 12 && hour <= 17) body.classList.add('time-day');
  else body.classList.add('time-night');
}

function registSW() {
  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' || location.hostname === 'localhost')
  ) {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        console.log('SW registered');
        reg.onupdatefound = () => reg.update();
      })
      .catch((err) => console.log('SW failed', err));
  }
}

async function startSignage(layout = 'timetable') {
  const startButton = document.getElementById(
    layout === 'countdown' ? 'startCountdownSignage' : 'startSignage',
  );
  const status = document.getElementById('homeStatus');
  startButton.disabled = true;

  try {
    const now = new Date();
    if (autoShutdownEnabled && isAfterAutoShutdownTime(now)) {
      setStatus(
        status,
        `${AUTO_SHUTDOWN_TIME_LABEL}以降は自動停止が有効なため、サイネージを開始できません。`,
        false,
      );
      return;
    }

    if (!('wakeLock' in navigator)) {
      throw new Error('このブラウザーは画面スリープ防止に対応していません。');
    }

    const lock = await navigator.wakeLock.request('screen');
    wakeLock = lock;
    signageActive = true;
    lock.addEventListener('release', handleWakeLockRelease, { once: true });
    document.getElementById('homeScreen').classList.add('hidden');
    const signageScreen = document.getElementById('signageScreen');
    signageScreen.classList.toggle('countdown-layout', layout === 'countdown');
    signageScreen.classList.remove('hidden');
    updateCountdowns();
    scheduleAutoShutdown(new Date());

    if (lock.released) handleWakeLockRelease();
  } catch (error) {
    console.error('Wake Lock request failed:', error);
    setStatus(
      status,
      '画面スリープ防止を開始できませんでした。画面を表示した状態で再度お試しください。',
      true,
    );
  } finally {
    startButton.disabled = false;
  }
}

function handleWakeLockRelease() {
  wakeLock = null;
  clearAutoShutdownTimer();

  if (!signageActive) return;

  signageActive = false;
  const signageScreen = document.getElementById('signageScreen');
  signageScreen.classList.add('hidden');
  signageScreen.classList.remove('countdown-layout');
  document.getElementById('homeScreen').classList.remove('hidden');
  setStatus(
    document.getElementById('homeStatus'),
    '画面スリープ防止が解除されたため、トップ画面に戻りました。',
    true,
  );
}

async function returnToHome(statusMessage = '') {
  signageActive = false;
  clearAutoShutdownTimer();
  const signageScreen = document.getElementById('signageScreen');
  signageScreen.classList.add('hidden');
  signageScreen.classList.remove('countdown-layout');
  document.getElementById('homeScreen').classList.remove('hidden');
  if (statusMessage) {
    setStatus(document.getElementById('homeStatus'), statusMessage, false);
  }

  const lock = wakeLock;
  wakeLock = null;
  if (lock && !lock.released) {
    try {
      await lock.release();
    } catch (error) {
      console.error('Wake Lock release failed:', error);
      setStatus(
        document.getElementById('homeStatus'),
        'トップ画面に戻りましたが、画面スリープ防止を解除できませんでした。',
        true,
      );
    }
  }
}

function startMascotPressTimer() {
  clearMascotPressTimer();
  mascotPressTimer = setTimeout(() => {
    mascotPressTimer = null;
    returnToHome();
  }, 700);
}

function clearMascotPressTimer() {
  if (mascotPressTimer === null) return;

  clearTimeout(mascotPressTimer);
  mascotPressTimer = null;
}

window.addEventListener('DOMContentLoaded', init);
