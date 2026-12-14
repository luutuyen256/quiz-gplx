import { app } from './engine.mjs';
import { questionPoints, lowestFirst } from './points.mjs';
import { preview as previewLegacyData } from './legacy.mjs';
import {
  buildStats,
  formatDate,
  formatPercent,
  getResumeAttempts,
  getStudyIds,
  scoreAttempt,
} from './stats.mjs';

const $ = (id) => document.getElementById(id);
const own = (value, key) => value !== null && typeof value === 'object' && Object.hasOwn(value, key);
const esc = (value) => String(value ?? '').replace(/[&<>\"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[char]));
const modeLabel = (mode) => ({ full: 'Quiz đầy đủ', visual: 'Quiz hình', custom: 'Đề tùy chỉnh' }[mode] || mode || 'Không rõ chế độ');
const chapterLabel = (chapter) => chapter ? `Chương ${chapter}` : 'Chưa rõ chương';
const stateFallback = { user: null, device: '', sourceId: '', status: 'local', pending: false, doc: {}, guestDoc: {}, conflicts: [], configured: false };

let QUESTIONS = [];
let CURRENT = stateFallback;
let legacyBackup = null;
let legacyPreview = null;
let toastTimer = null;

function showToast(message, kind = '') {
  const box = $('toast');
  box.textContent = message;
  box.className = `toast ${kind}`.trim();
  box.hidden = !message;
  clearTimeout(toastTimer);
  if (message) toastTimer = setTimeout(() => { box.hidden = true; }, 4200);
}

function showNotice(message, kind = 'error') {
  const box = $('globalNotice');
  box.textContent = message || '';
  box.className = `notice ${kind}`.trim();
  box.hidden = !message;
}

function activeDoc() {
  return CURRENT.user ? (CURRENT.doc || {}) : (CURRENT.guestDoc || {});
}

function attemptsFrom(doc) {
  const attempts = doc && typeof doc.attempts === 'object' && doc.attempts ? doc.attempts : {};
  return Object.keys(attempts).filter((id) => own(attempts, id) && attempts[id] && typeof attempts[id] === 'object')
    .map((id) => ({ id, ...attempts[id] }));
}

function answerCount(attempt) {
  return attempt && typeof attempt.answers === 'object' && attempt.answers
    ? Object.keys(attempt.answers).length
    : 0;
}

function renderStatus() {
  const loggedIn = Boolean(CURRENT.user);
  const status = CURRENT.status || 'Chỉ trên máy';
  const cls = !loggedIn ? '' : status === 'Đã đồng bộ' ? 'ok' : 'warn';
  $('syncStatus').className = `badge ${cls}`.trim();
  const saving = status === 'Đang chờ đồng bộ' || status === 'Đang kiểm tra…';
  $('syncStatus').textContent = status.startsWith('Không thể lưu') ? 'Chưa lưu' : !loggedIn ? 'Chỉ trên máy' : cls === 'ok' ? 'Đã lưu' : saving ? 'Đang lưu…' : 'Chưa đồng bộ';
  const coded = loggedIn && (CURRENT.user.id === 'personal' || CURRENT.user.id.startsWith('profile-'));
  const profile = CURRENT.user?.id.startsWith('profile-') ? `Hồ sơ ${CURRENT.user.id.slice(8,14)}` : CURRENT.user?.email || 'Hồ sơ cũ';
  $('overviewSubtitle').textContent = loggedIn
    ? `${profile} · ${CURRENT.device}`
    : 'Tiến độ trên máy này';
  $('accountSubtitle').textContent = loggedIn ? `${profile} · Tự lưu sau mỗi đáp án khi có mạng.` : 'Bài chỉ lưu trên máy này. Dùng mã để học tiếp trên máy khác, không cần tài khoản.';
  $('accountInfo').textContent = (cls === 'warn' && !saving) || status.startsWith('Không thể lưu') ? status : '';
  $('profileGuest').hidden = loggedIn;
  $('copyCode').hidden = $('codeHint').hidden = !coded;
  $('syncBtn').hidden = $('importGuestBtn').hidden = !loggedIn;
  $('authLoggedIn').hidden = !loggedIn;
  $('accountExportBtn').hidden = !loggedIn;
  if (document.activeElement !== $('deviceName')) $('deviceName').value = CURRENT.device || '';
}

function renderMetrics() {
  const points = questionPoints(QUESTIONS, activeDoc().attempts ?? {});
  const total = [...points.values()].reduce((sum, value) => sum + value, 0);
  $('pointsTotal').textContent = `${total.toLocaleString('vi-VN')} điểm luyện tập`;
  $('pointsList').textContent = [...points].sort((left, right) => left[1] - right[1])
    .map(([id, value]) => `Câu ${id}: ${value} đ`).join('  ·  ');
  const filter = $('retryFilter').value !== 'original';
  const stats = buildStats(activeDoc(), QUESTIONS, { includeRetries: filter });
  const items = [
    ['uniqueAnswered', 'Câu đã trả lời', 'accent'],
    ['uniqueUnseen', 'Câu chưa làm', ''],
    ['wrongLatest', 'Sai gần nhất', 'bad'],
    ['criticalWrong', 'Câu điểm liệt cần ôn', 'bad'],
    ['accuracy', 'Tỷ lệ đúng đáp án', 'good', formatPercent],
    ['submittedCount', 'Lượt đã nộp', ''],
    ['inProgressCount', 'Bài đang dở', ''],
    ['attemptCount', 'Tổng lượt', ''],
  ];
  $('metrics').innerHTML = items.map(([key, label, cls, formatter]) => {
    const value = formatter ? formatter(stats[key]) : stats[key];
    return `<div class="metric ${cls}"><b>${esc(value)}</b><span>${label}</span></div>`;
  }).join('');
}

function renderResume() {
  const rows = getResumeAttempts(activeDoc());
  $('resumeList').innerHTML = rows.length ? rows.map((attempt) => {
    const score = scoreAttempt(attempt, QUESTIONS);
    return `<article class="list-item"><div class="list-item-head"><strong>${esc(modeLabel(attempt.mode))} · ${esc(attempt.id)}</strong><span class="badge warn">${esc(attempt.idx == null ? 'Chưa rõ vị trí' : `Câu ${Number(attempt.idx) + 1}`)}</span></div><small>${esc(attempt.device || 'Thiết bị chưa đặt tên')} · ${score.answered}/${score.total || answerCount(attempt)} câu đã trả lời · ${formatDate(attempt.updatedAt || attempt.startedAt)}</small><div class="actions"><button data-resume="${esc(attempt.id)}" type="button">Tiếp tục</button></div></article>`;
  }).join('') : '<div class="empty">Không có bài dở. Bạn có thể bắt đầu một bài mới từ trang chủ.</div>';
}

function renderHistory() {
  const rows = attemptsFrom(activeDoc()).sort((a, b) => String(b.updatedAt || b.startedAt || '').localeCompare(String(a.updatedAt || a.startedAt || '')));
  $('historyBody').innerHTML = rows.length ? rows.map((attempt) => {
    const score = scoreAttempt(attempt, QUESTIONS);
    const result = attempt.submitted ? `${score.correct}/${score.total} · ${formatPercent(score.examScore)}` : `${score.answered}/${score.total} đã trả lời`;
    return `<tr><td>${esc(formatDate(attempt.updatedAt || attempt.startedAt))}</td><td><strong>${esc(modeLabel(attempt.mode))}</strong>${attempt.retry ? '<br><small>làm lại</small>' : ''}</td><td>${esc(attempt.device || 'Chưa rõ')}</td><td>${esc(result)}</td><td><button data-resume="${esc(attempt.id)}" type="button">${attempt.submitted ? 'Đối chiếu' : 'Tiếp tục'}</button></td></tr>`;
  }).join('') : '<tr><td colspan="5" class="empty">Chưa có lượt làm nào.</td></tr>';
}

function renderBreakdowns() {
  const stats = buildStats(activeDoc(), QUESTIONS, { includeRetries: $('retryFilter').value !== 'original' });
  const chapter = stats.chapters.length ? stats.chapters.map((row) => `<div class="breakdown-row"><span>${esc(chapterLabel(row.chapter))}</span><b>${row.correct}/${row.answered} · ${formatPercent(row.accuracy)}</b></div>`).join('') : '<div class="empty">Chưa có dữ liệu.</div>';
  const device = stats.devices.length ? stats.devices.map((row) => `<div class="breakdown-row"><span>${esc(row.device)}</span><b>${row.attempts} lượt</b></div>`).join('') : '<div class="empty">Chưa có dữ liệu.</div>';
  const days = stats.days.slice(0, 7).length ? stats.days.slice(0, 7).map((row) => `<div class="breakdown-row"><span>${esc(row.day)}</span><b>${row.attempts} lượt · ${row.answered} câu</b></div>`).join('') : '<div class="empty">Chưa rõ ngày.</div>';
  $('breakdowns').innerHTML = `<div class="breakdown"><h3>Theo chương</h3>${chapter}</div><div class="breakdown"><h3>Theo thiết bị</h3>${device}</div><div class="breakdown"><h3>Theo ngày</h3>${days}</div>`;
}

function renderSets() {
  const sets = activeDoc()?.sets && typeof activeDoc().sets === 'object' ? activeDoc().sets : {};
  const rows = Object.keys(sets).filter((id) => own(sets, id) && sets[id] && typeof sets[id] === 'object').map((id) => sets[id]);
  $('setsList').innerHTML = rows.length ? rows.map((set) => `<article class="list-item"><div class="list-item-head"><strong>${esc(set.label || set.id || 'Đề không tên')}</strong><span class="badge">${Array.isArray(set.order) ? set.order.length : 0} câu</span></div><small>${esc(set.id || '')}</small><div class="actions"><button data-study-set="${esc(set.id || '')}" type="button">Học đề này</button></div></article>`).join('') : '<div class="empty">Chưa có đề tùy chỉnh được lưu.</div>';
}

function renderConflicts() {
  const conflicts = Array.isArray(CURRENT.conflicts) ? CURRENT.conflicts : [];
  $('conflictsPanel').hidden = conflicts.length === 0;
  $('conflictsList').innerHTML = conflicts.map((conflict) => `<article class="list-item conflict"><div class="list-item-head"><strong>${esc(conflict.title || conflict.id)}</strong><span class="badge warn">Cần chọn</span></div><p>${esc(conflict.detail || 'Dữ liệu local và remote khác nhau.')}</p><div class="choice-list"><button data-resolve="local" data-conflict="${esc(conflict.id)}" type="button">Giữ máy này</button><button data-resolve="remote" data-conflict="${esc(conflict.id)}" type="button">Giữ tài khoản</button><button data-resolve="both" data-conflict="${esc(conflict.id)}" type="button">Giữ cả hai</button></div></article>`).join('');
}

function renderAll() {
  renderStatus();
  renderMetrics();
  renderResume();
  renderHistory();
  renderBreakdowns();
  renderSets();
  renderConflicts();
}

function downloadJson(filename, value) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseLegacy(value) {
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object') throw new Error('Bản sao phải là một đối tượng JSON.');
    return parsed;
  } catch (error) {
    throw new Error(`JSON không hợp lệ: ${error.message}`);
  }
}

function renderLegacyPreview(result) {
  legacyPreview = result || { changes: [], errors: [] };
  const changes = Array.isArray(legacyPreview.changes) ? legacyPreview.changes : [];
  const errors = Array.isArray(legacyPreview.errors) ? legacyPreview.errors : [];
  $('legacyPreview').hidden = false;
  $('legacyPreview').innerHTML = `${errors.length ? `<div class="notice error">${errors.map((error) => `<div>${esc(error)}</div>`).join('')}</div>` : ''}${changes.length ? `<div class="list">${changes.map((change, index) => {
    let choices = Array.isArray(change.choices) && change.choices.length ? change.choices : [{ value: 'accept', label: 'Nhập mục này' }, { value: 'skip', label: 'Bỏ qua' }];
    if (change.status === 'review') choices = [{value:'',label:'Chọn cách xử lý…'}, ...choices];
    if (change.status === 'duplicate') choices = [{value:'skip',label:'Đã nhập · bỏ qua'}];
    return `<article class="list-item"><div class="list-item-head"><strong>${esc(change.title || change.key || `Mục ${index + 1}`)}</strong><span class="badge ${change.status === 'review' ? 'warn' : 'ok'}">${esc(({new:'Mới',review:'Cần chọn',duplicate:'Trùng'})[change.status] || 'Mới')}</span></div><p>${esc(change.detail || '')}</p><label class="field"><span>Quyết định</span><select data-legacy-key="${esc(change.key || '')}">${choices.map((choice) => `<option value="${esc(choice.value)}">${esc(choice.label || choice.value)}</option>`).join('')}</select></label></article>`;
  }).join('')}</div><div class="form-actions" style="margin-top:10px"><button id="applyLegacyBtn" class="primary" type="button">Nhập theo lựa chọn</button></div>` : '<div class="empty">Không có mục hợp lệ để hiển thị.</div>'}`;
}

async function previewLegacy() {
  const raw = $('legacyText').value.trim();
  if (!raw) return showToast('Hãy chọn file hoặc dán JSON bản sao trước.', 'error');
  try {
    legacyBackup = parseLegacy(raw);
    let result;
    result = await previewLegacyData(legacyBackup, activeDoc(), QUESTIONS);
    renderLegacyPreview(result);
    showToast('Đã đọc bản sao. Chưa có dữ liệu nào được nhập.', 'ok');
  } catch (error) {
    legacyBackup = null;
    $('legacyPreview').hidden = true;
    showToast(error.message || 'Không thể xem trước bản sao.', 'error');
  }
}

async function applyLegacy() {
  if (!legacyBackup) return showToast('Hãy xem trước một bản sao trước.', 'error');
  const decisions = {};
  document.querySelectorAll('[data-legacy-key]').forEach((select) => { decisions[select.dataset.legacyKey] = select.value; });
  try {
    await app.importLegacy(legacyBackup, decisions);
    legacyBackup = null;
    legacyPreview = null;
    $('legacyPreview').hidden = true;
    showToast('Đã gửi dữ liệu nhập vào hàng đợi xử lý.', 'ok');
  } catch (error) {
    showToast(error.message || 'Nhập bản sao thất bại.', 'error');
  }
}

async function callAction(action, successMessage) {
  try {
    await action();
    if (successMessage) showToast(successMessage, 'ok');
  } catch (error) {
    showToast(error.message || 'Thao tác thất bại.', 'error');
  }
}

function bindEvents() {
  async function connect(create) {
    const controls = $('profileGuest').querySelectorAll('button,input');
    controls.forEach(control => control.disabled = true);
    $('accountInfo').textContent = create ? 'Đang tạo hồ sơ…' : 'Đang mở hồ sơ…';
    try {
      await app.connect($('profileInput').value, create);
      showToast(create ? 'Đã tạo hồ sơ. Hãy sao chép và cất mã ngay.' : 'Đã mở hồ sơ.', 'ok');
    } catch (error) {
      $('accountInfo').textContent = error instanceof TypeError || error.name === 'TimeoutError' ? 'Không kết nối được. Hãy kiểm tra mạng và thử lại.' : error.message;
    } finally {
      controls.forEach(control => control.disabled = false);
    }
  }
  $('createProfile').onclick = () => connect(true);
  $('openProfile').onsubmit = event => { event.preventDefault(); connect(false); };
  $('hideCode').onclick = () => { $('visibleCode').value = ''; $('manualCopy').hidden = true; };
  $('copyCode').onclick = () => callAction(async () => {
    const code = app.profileCode();
    if (!code) throw Error('Hãy tải lại trang để kiểm tra hồ sơ.');
    try {
      await navigator.clipboard.writeText(code);
      showToast('Đã sao chép mã. Hãy cất ở nơi riêng tư.', 'ok');
    } catch {
      if (code !== app.profileCode()) return;
      $('manualCopy').hidden = false;
      $('visibleCode').value = code;
      $('visibleCode').select();
      showToast('Hãy sao chép mã đang được chọn rồi bấm Ẩn mã.');
    }
  });
  $('retryFilter').addEventListener('change', renderAll);
  $('syncBtn').addEventListener('click', () => callAction(() => app.sync(), 'Đã yêu cầu đồng bộ.'));
  $('guestExportBtn').addEventListener('click', () => downloadJson('gplx-guest-document.json', CURRENT.guestDoc || {}));
  $('accountExportBtn').addEventListener('click', () => downloadJson('gplx-account-document.json', CURRENT.doc || {}));
  $('legacyExportBtn').addEventListener('click', () => callAction(async () => downloadJson('gplx-legacy-backup.json', await app.exportBackup()), 'Đã xuất bản sao legacy.'));
  $('clearLegacyBtn').addEventListener('click', () => { legacyBackup = null; legacyPreview = null; $('legacyText').value = ''; $('legacyPreview').hidden = true; });
  $('previewLegacyBtn').addEventListener('click', previewLegacy);
  $('previewDeviceBtn').addEventListener('click', () => callAction(async () => {
    $('legacyText').value = JSON.stringify(await app.exportBackup());
    await previewLegacy();
  }));
  $('legacyText').addEventListener('input', () => { legacyBackup = null; $('legacyPreview').hidden = true; });
  $('legacyFile').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    $('clearLegacyBtn').click();
    if (file.size > 4194304) return showToast('Bản sao vượt quá 4 MB.', 'error');
    try { $('legacyText').value = await file.text(); }
    catch { return showToast('Không đọc được tệp đã chọn.', 'error'); }
    showToast(`Đã đọc ${file.name}. Bấm “Xem trước nhập” để kiểm tra.`);
  });

  $('importGuestBtn').onclick = () => {
    if (confirm('Gộp bài đã làm trên máy khi chưa mở hồ sơ vào hồ sơ hiện tại?')) callAction(() => app.importGuest(), 'Đã gộp bài trên máy.');
  };
  $('logoutBtn').onclick = () => {
    if (confirm($('copyCode').hidden ? 'Đăng xuất trên máy này?' : 'Bạn đã cất mã chưa? Sau khi ngắt kết nối, bạn cần mã để mở lại hồ sơ này.')) callAction(() => app.logout(), 'Đã ngắt kết nối. Bạn có thể nhập mã khác.');
  };
  $('saveDeviceBtn').addEventListener('click', () => callAction(() => app.setDevice($('deviceName').value.trim()), 'Đã lưu tên thiết bị.'));
  document.addEventListener('click', async (event) => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.id === 'applyLegacyBtn') return applyLegacy();
    if (target.dataset.resume) return callAction(() => app.resume(target.dataset.resume));
    if (target.dataset.study || target.dataset.studySet) {
      const mode = target.dataset.study;
      const ids = mode ? getStudyIds(activeDoc(), QUESTIONS, mode, { includeRetries: $('retryFilter').value !== 'original' }) : (activeDoc()?.sets?.[target.dataset.studySet]?.order || []);
      if (!ids.length) return showToast('Danh sách câu đang trống.', 'error');
      const pool = new Set(ids);
      return callAction(() => app.study(mode ? lowestFirst(QUESTIONS.filter(question => pool.has(question.id)), activeDoc().attempts) : ids));
    }
    if (target.dataset.resolve) {
      return callAction(() => app.resolve(target.dataset.conflict, target.dataset.resolve), 'Đã lưu lựa chọn đối chiếu.');
    }
  });
}

async function init() {
  bindEvents();
  try {
    const [questions] = await Promise.all([
      fetch(new URL('../questions.json', import.meta.url), { cache: 'no-store' }).then((response) => {
        if (!response.ok) throw new Error(`Không tải được ngân hàng câu hỏi (${response.status}).`);
        return response.json();
      }),
      app.ready,
    ]);
    QUESTIONS = Array.isArray(questions) ? questions : [];
    CURRENT = app.state();
    if (app.linkError) showNotice(app.linkError);
    renderAll();
    app.subscribe(() => {
      try {
        const next = app.state();
        if (CURRENT.user?.id !== next.user?.id) {
          $('clearLegacyBtn').click();
          $('hideCode').click();
          $('profileInput').value = '';
          showNotice('');
        }
        CURRENT = next;
        renderAll();
      } catch (error) {
        showNotice(error.message || 'Không đọc được trạng thái đồng bộ.');
      }
    });
  } catch (error) {
    showNotice(error.message || 'Không thể khởi tạo trang tiến độ.');
    $('syncStatus').className = 'badge bad';
    $('syncStatus').textContent = 'Lỗi tải';
  }
}

init();
