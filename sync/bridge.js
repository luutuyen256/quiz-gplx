/* Classic bridge for legacy quiz pages. It is intentionally dependency-free. */
(function (global) {
  "use strict";

  var LEGACY_KEYS = new Set([
    "gplx-quiz-v1",
    "gplx-quiz-visual-v1",
    "gplx-selected-ids",
    "gplx-flashcards-v1",
    "gplx-custom-exam-v1"
  ]);
  var scopeKey = "gplx-v2-scope";
  var scope = "guest";
  var app = null;
  var readyResolve;
  var lastCustom = null;
  var pending = [];
  var listeners = new Set();
  var legacyAttemptIds = new Map();
  var reloading = false;
  var saveError = '';

  function nativeGet(key) {
    try { return global.localStorage.getItem(key); } catch (_) { return null; }
  }
  function nativeHas(key) {
    try { return global.localStorage.getItem(key) !== null; } catch (_) { return false; }
  }
  function nativeSet(key, value) {
    try { global.localStorage.setItem(key, String(value)); } catch (_) {}
  }
  function scopedKey(key) { return "gplx-v2:" + scope + ":" + key; }
  function currentScope() {
    var value = nativeGet(scopeKey);
    return value || "guest";
  }
  function read(key) {
    if (!LEGACY_KEYS.has(key)) return nativeGet(key);
    var scoped = scopedKey(key);
    if (nativeHas(scoped)) return nativeGet(scoped);
    return scope === "guest" ? nativeGet(key) : null;
  }
  function write(key, value) {
    if (!LEGACY_KEYS.has(key)) {
      nativeSet(key, value);
      return;
    }
    nativeSet(scopedKey(key), value);
  }
  function tombstone(key) {
    if (LEGACY_KEYS.has(key)) nativeSet(scopedKey(key), "null");
    else {
      try { global.localStorage.removeItem(key); } catch (_) {}
    }
  }
  function parse(value, fallback) {
    if (value === null || value === undefined) return fallback;
    try { return JSON.parse(value); } catch (_) { return fallback; }
  }
  function clone(value) {
    if (value == null) return value;
    try { return JSON.parse(JSON.stringify(value)); } catch (_) { return value; }
  }
  function uuid() {
    try {
      if (global.crypto && typeof global.crypto.randomUUID === "function") return global.crypto.randomUUID();
    } catch (_) {}
    return "c-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + Math.random().toString(36).slice(2);
  }
  function isoNow() { return new Date().toISOString(); }
  function queue(method, args) {
    if (reloading || scope !== currentScope()) return;
    var item = { method: method, args: args.map(clone) };
    if (app && typeof app[method] === "function") {
      Promise.resolve().then(function () { return app[method].apply(app, item.args); }).catch(function (error) {
        saveError = error.message || 'Chưa lưu được bài';
        notify();
      });
    } else {
      pending.push(item);
    }
  }
  function flush() {
    if (!app) return;
    var items = pending.splice(0);
    items.forEach(function (item) { queue(item.method, item.args); });
  }
  function markIds(kind, before, after) {
    function ids(raw) {
      var value = parse(raw, null);
      var list = kind === 'selected' ? (Array.isArray(value) ? value : []) :
        Object.keys(value?.learned || {}).filter(id => value.learned[id]);
      return new Set(list.map(Number).filter(id => Number.isInteger(id) && id >= 1 && id <= 600));
    }
    var oldIds = ids(before), newIds = ids(after);
    new Set([...oldIds, ...newIds]).forEach(function (id) {
      if (oldIds.has(id) !== newIds.has(id)) queue("mark", [kind, id, newIds.has(id)]);
    });
  }
  function attemptFrom(key, raw) {
    var value = parse(raw, null);
    if (!value || typeof value !== "object" || !Array.isArray(value.order)) return null;
    var mode = key === "gplx-quiz-visual-v1" ? "visual" : "full";
    if (typeof value.id !== "string" || !value.id) {
      var legacyKey = key + "|" + JSON.stringify(value.order) + "|" + Boolean(value.retry);
      value.id = legacyAttemptIds.get(legacyKey) || uuid();
      legacyAttemptIds.set(legacyKey, value.id);
    }
    if (!value.startedAt) value.startedAt = isoNow();
    if (value.parentId === undefined) value.parentId = null;
    value.mode = mode;
    value.updatedAt = isoNow();
    value.device = typeof value.device === "string" ? value.device : "";
    value.retry = value.retry === true;
    value.submitted = value.submitted === true;
    value.idx = Number.isInteger(value.idx) ? value.idx : 0;
    value.answers = value.answers && typeof value.answers === "object" ? value.answers : {};
    return value;
  }
  function setLearningItem(key, value) {
    var before = read(key);
    write(key, value);
    if (key === "gplx-selected-ids") markIds("selected", before, value);
    else if (key === "gplx-flashcards-v1") markIds("learned", before, value);
    else if (key === "gplx-custom-exam-v1") {
      var custom = parse(value, null);
      if (custom && Array.isArray(custom.selectedIds)) queue("saveSet", [custom.selectedIds]);
    } else if (key === "gplx-quiz-v1" || key === "gplx-quiz-visual-v1") {
      var attempt = attemptFrom(key, value);
      if (attempt) {
        write(key, JSON.stringify(attempt));
        queue("record", [attempt, parse(before, null)]);
      }
    }
  }
  function removeLearningItem(key) {
    var before = read(key);
    tombstone(key);
    if (key === "gplx-selected-ids") markIds("selected", before, "[]");
    if (key === "gplx-flashcards-v1") markIds("learned", before, "{}");
    if (key === "gplx-custom-exam-v1") queue("saveSet", [[]]);
  }
  function setScope(next, reload) {
    next = next || "guest";
    if (next === scope) return;
    pending.length = 0;
    if (reload && !reloading && global.location && typeof global.location.reload === "function") {
      reloading = true;
      global.location.reload();
      return;
    }
    scope = next;
  }
  function notify() { listeners.forEach(function (fn) { try { fn(); } catch (_) {} }); }
  function observeApp() {
    if (!app) return;
    var checkScope = function () {
      try {
        var state = typeof app.state === "function" ? app.state() : null;
        var next = state && state.user && state.user.id ? String(state.user.id) : "guest";
        setScope(next, next !== scope);
        notify();
      } catch (_) {}
    };
    if (typeof app.subscribe === "function") app.subscribe(checkScope);
    checkScope();
  }

  scope = currentScope();
  var ready = new Promise(function (resolve) { readyResolve = resolve; });
  var script = document.currentScript;
  var engineUrl = script && script.src ? new URL("./engine.mjs", script.src).href : "./sync/engine.mjs";
  Promise.resolve().then(function () { return import(engineUrl); }).then(async function (module) {
    const engine = module.app || (module.default && module.default.app) || module.default;
    if (!engine) throw new Error("sync/engine.mjs không xuất app");
    await engine.ready;
    app = engine;
    observeApp();
    flush();
    readyResolve(app);
    notify();
  }).catch(function (error) {
    saveError = 'Không mở được kho tiến độ. Hãy tải lại trang.';
    console.warn("GPLX sync engine unavailable; vẫn dùng lưu cục bộ", error);
    readyResolve(null);
    notify();
  });

  global.addEventListener("storage", function (event) {
    if (event.key === scopeKey && event.newValue && event.newValue !== scope) setScope(event.newValue, true);
  });

  // The quiz rebuilds its toolbar after every answer; keep the link in the scrollable tools row.
  var bar = document.getElementById('bar');
  var link = document.createElement('a');
  link.href = 'progress.html';
  link.style.cssText = 'flex:none;color:inherit;font-size:.8rem;white-space:nowrap;padding:6px';
  function showStatus() {
    var state = app?.state?.();
    var status = saveError || state?.status || 'Chỉ trên máy';
    link.textContent = saveError ? '⚠ Chưa lưu' : !state?.user ? 'Chỉ trên máy · Hồ sơ' : status === 'Đã đồng bộ' ? 'Đã lưu' : ['Đang chờ đồng bộ','Đang kiểm tra…'].includes(status) ? 'Đang lưu…' : '⚠ Chưa đồng bộ';
    link.title = 'Tiến độ của tôi · ' + status;
    link.setAttribute('aria-label',link.title);
    var host = bar?.querySelector('.bar-tools') || bar || document.querySelector('.bar, #builderView, .topbar');
    if (host && link.parentNode !== host) host.append(link);
  }
  listeners.add(showStatus);
  if (bar) new MutationObserver(showStatus).observe(bar, {childList:true});
  showStatus();

  global.GPLX = {
    ready: ready,
    startLowest: async function (button, pool, count, start) {
      if (button.disabled) return;
      button.disabled = true;
      const label = button.textContent;
      button.textContent = 'Đang lấy điểm…';
      try {
        const engine = await ready;
        if (!engine || saveError || reloading) throw Error(saveError || 'Hãy tải lại trang để mở tiến độ.');
        const order = await engine.newOrder(pool, count);
        if (!order.length) throw Error('Không có câu phù hợp. Hãy đổi bộ lọc.');
        if (button.isConnected && !reloading) start(order);
      } catch (error) {
        global.alert(error.message);
      } finally {
        button.disabled = false;
        button.textContent = label;
      }
    },
    showPoints: async function (host, attempt, byId) {
      const engine = await ready;
      if (!engine || !host?.isConnected || reloading) return;
      host.textContent = '+' + engine.attemptPoints(attempt, byId).toLocaleString('vi-VN') + ' điểm luyện tập';
    },
    takeOpen: function (mode, key) {
      try {
        var item = parse(global.sessionStorage.getItem('gplx-v2-open'), null);
        if (!item) return null;
        global.sessionStorage.removeItem('gplx-v2-open');
        var a = item.attempt;
        if (item.scope !== scope || !a || a.mode !== mode || !Array.isArray(a.order) || !a.order.length) return null;
        if (mode === 'custom') lastCustom = clone(a);
        if (key) {
          var prefs = parse(read(key), null);
          a.auto = prefs?.auto !== false;
          a.sound = prefs?.sound !== false;
          write(key, JSON.stringify(a));
        }
        return a;
      } catch (_) { return null; }
    },
    keys: Object.freeze(Array.from(LEGACY_KEYS)),
    getScope: function () { return scope; },
    getItem: function (key) { return read(String(key)); },
    setItem: function (key, value) {
      key = String(key);
      if (LEGACY_KEYS.has(key)) setLearningItem(key, String(value));
      else write(key, String(value));
    },
    removeItem: function (key) {
      key = String(key);
      if (LEGACY_KEYS.has(key)) removeLearningItem(key); else tombstone(key);
    },
    createAttempt: function (options) {
      options = options || {};
      return {
        id: uuid(),
        mode: options.mode === "visual" ? "visual" : options.mode === "custom" ? "custom" : "full",
        order: Array.isArray(options.order) ? options.order.slice() : [],
        answers: {},
        idx: 0,
        submitted: false,
        retry: options.retry === true,
        parentId: typeof options.parentId === "string" ? options.parentId : null,
        device: "",
        updatedAt: isoNow(),
        startedAt: isoNow()
      };
    },
    recordAttempt: function (attempt) {
      if (!attempt || typeof attempt !== "object") return;
      var value = clone(attempt);
      if (typeof value.id !== "string" || !value.id) value.id = uuid();
      if (!value.startedAt) value.startedAt = isoNow();
      value.updatedAt = isoNow();
      queue("record", [value, lastCustom]);
      lastCustom = value;
    },
    mark: function (kind, id, enabled) { queue("mark", [kind, Number(id), Boolean(enabled)]); },
    saveSet: function (ids) { queue("saveSet", [Array.isArray(ids) ? ids.slice() : []]); },
    onChange: function (fn) { if (typeof fn === "function") { listeners.add(fn); return function () { listeners.delete(fn); }; } return function () {}; },
    state: function () { return app && typeof app.state === "function" ? app.state() : null; }
  };
})(window);
