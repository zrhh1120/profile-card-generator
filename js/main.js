/*!
 * 自介条生成器 · js/main.js
 * 入口：状态管理、Tab 切换、预览舞台缩放、撤销/重做、自动保存（localStorage）、
 * 手动保存/读取、导入导出入口、提示与加载遮罩、预览点击定位到编辑器。
 *
 * 数据流：
 *   update(mutator) → 修改数据 → 渲染预览（局部或全部） → 设置区同步 → 防抖保存 → 撤销栈
 *
 * 加载顺序：data.js → render.js → main.js → editor.js → settings.js → export.js
 */
(function (win) {
  'use strict';

  var doc = win.document;
  var D = win.CardData;
  var R = win.CardRender;
  var EDITOR = win.CardEditor;
  var SETTINGS = win.CardSettings;
  var EXPORTER = win.CardExport;

  var STORAGE_KEY = D.STORAGE_KEY;
  var MAX_HISTORY = 60;

  var els = {};
  var state = null;              // 当前数据对象
  var saveTimer = null;
  var stageScale = 1;        // 编辑器内联预览的缩放
  var secondaryScale = 1;    // 预览 Tab 的缩放
  var dirty = false;
  var pendingUndo = null;        // { data, structural, at }
  var undoStack = [];
  var redoStack = [];
  var busyCount = 0;
  var lastSavedAt = null;
  var storageAvailable = true;

  /* ================================================================== *
   * 1. 启动
   * ================================================================== */
  function boot() {
    // 加载顺序：data → render → main → editor → settings → export；后三者需在 boot 时再取
    EDITOR = win.CardEditor;
    SETTINGS = win.CardSettings;
    EXPORTER = win.CardExport;
    cacheEls();
    checkStorage();
    setupTabs();
    setupActions();
    setupStage();
    setupShortcuts();
    setupOverlay();

    state = loadOrCreate();
    noticeOldStorage();
    R.setLocator(onPreviewClick);
    EDITOR.mount(els.editorPane, { notify: toast, focus: focusEditor });
    SETTINGS.mount(els.settingsPane, { notify: toast });
    renderPreview(true);
    SETTINGS.sync();
    syncHeader();
    switchTab(location.hash && location.hash.indexOf('#tab=') === 0 ? location.hash.slice(5) : 'editor');
    exposeDebug();
  }

  function cacheEls() {
    els.headerTitle = doc.querySelector('[data-role="app-title"]');
    els.status = doc.querySelector('[data-role="status"]');
    els.statusText = doc.querySelector('[data-role="status-text"]');
    els.tabs = Array.prototype.slice.call(doc.querySelectorAll('[data-tab]'));
    els.panels = Array.prototype.slice.call(doc.querySelectorAll('[data-panel]'));
    els.editorPane = doc.getElementById('editorPane');
    els.previewPane = doc.getElementById('previewPane');
    els.previewHost = doc.getElementById('previewHost');
    els.stage = doc.getElementById('previewStage');
    els.stageWrap = doc.getElementById('previewStageWrap') || els.stage;
    els.zoomLabel = doc.querySelector('[data-role="zoom-label"]');
    els.stage2 = doc.getElementById('previewStage2');
    els.stage2Wrap = doc.getElementById('previewPane');
    els.zoomLabel2 = doc.querySelector('[data-role="zoom-label2"]');
    els.previewPaneWrap = doc.getElementById('previewPaneWrap');
    els.previewSize = doc.querySelector('[data-role="preview-size"]');
    els.settingsPane = doc.getElementById('settingsPane');
    els.operationPane = doc.getElementById('operationPane');
    els.dataPane = doc.getElementById('dataPane');
    els.dataArea = doc.querySelector('[data-role="data-area"]');
    els.dataSummary = doc.querySelector('[data-role="data-summary"]');
    els.overlay = doc.getElementById('busyOverlay');
    els.overlayText = doc.querySelector('[data-role="busy-text"]');
    els.toastHost = doc.getElementById('toastHost');
    els.blockCount = doc.querySelector('[data-role="block-count"]');
  }

  function checkStorage() {
    try {
      var k = '__test__' + Date.now();
      win.localStorage.setItem(k, '1');
      win.localStorage.removeItem(k);
      storageAvailable = true;
    } catch (err) {
      storageAvailable = false;
    }
  }

  /* ================================================================== *
   * 2. Tab 切换
   * ================================================================== */
  function setupTabs() {
    els.tabs.forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
    });
  }

  function switchTab(name) {
    var valid = ['editor', 'preview', 'settings', 'operation', 'data'];
    if (valid.indexOf(name) < 0) name = 'editor';
    els.tabs.forEach(function (btn) {
      var on = btn.getAttribute('data-tab') === name;
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
    });
    els.panels.forEach(function (panel) {
      panel.hidden = panel.getAttribute('data-panel') !== name;
    });
    try {
      history.replaceState(null, '', '#tab=' + name);
    } catch (e) { /* file:// 下也可能受限，忽略 */ }
    if (name === 'preview' || name === 'editor') {
      requestAnimationFrame(fitStage);
    }
    if (name === 'preview') {
      requestAnimationFrame(fitSecondaryStage);
      var meta2 = doc.querySelectorAll('[data-role="preview-meta"]');
      if (meta2.length) refreshActionSummary();
    }
    if (name === 'data') syncDataArea();
    if (name === 'settings' && SETTINGS) SETTINGS.sync();
    if (name === 'operation') refreshActionSummary();
  }

  /* ================================================================== *
   * 3. 预览舞台：按真实像素渲染，再等比缩放显示
   * ================================================================== */
  function setupStage() {
    if (!els.previewHost) return;
    R.attachLocator(els.previewHost);
    if (els.stage2) R.attachLocator(els.stage2);
    var resize = debounce(fitStage, 60);
    if (win.ResizeObserver) {
      var ro = new win.ResizeObserver(resize);
      ro.observe(els.previewHost);
    }
    win.addEventListener('resize', resize);
  }

  function fitStage() {
    if (!els.previewHost || !els.stage) return;
    var available = els.previewHost.clientWidth;
    if (!available) return;
    var logical = state ? Number(state.settings.width) || 460 : 460;
    var pad = 0;
    var style = win.getComputedStyle(els.previewHost);
    pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    var usable = Math.max(120, available - pad - 2);
    stageScale = Math.min(1, usable / logical);
    applyScale();
  }

  function applyScale() {
    if (!els.stage) return;
    var root = els.stage.querySelector('.card-root');
    var logicalW = state ? Number(state.settings.width) || 460 : 460;
    els.stage.style.width = Math.round(logicalW * stageScale * 100) / 100 + 'px';
    var scaler = els.stage.querySelector('.card-scale');
    if (!scaler) return;
    scaler.style.width = logicalW + 'px';
    scaler.style.transform = 'scale(' + stageScale + ')';
    scaler.style.marginBottom = '0px';
    // 缩放后的高度由 wrapper 撑开，避免下方留白
    requestAnimationFrame(function () {
      if (!root) return;
      var h = root.getBoundingClientRect().height;
      els.stage.style.height = Math.ceil(h) + 'px';
      if (els.previewSize) els.previewSize.textContent = logicalW + ' × ' + Math.round(root.offsetHeight) + ' px';
    });
    if (els.zoomLabel) els.zoomLabel.textContent = Math.round(stageScale * 100) + '%';
  }

  function setStageScale(scale) {
    stageScale = scale;
    if (els.zoomLabel) els.zoomLabel.textContent = Math.round(scale * 100) + '%';
    applyScale();
    if (scale > 1 && els.previewHost && els.previewHost.scrollWidth > els.previewHost.clientWidth) {
      // 放大超过容器宽度时允许横向滚动，并给出提示
      els.previewHost.style.overflowX = 'auto';
      toastOnce('放大后超出容器，可横向滚动查看', 'warn');
    }
  }

  function setSecondaryScale(scale) {
    secondaryScale = scale;
    applySecondaryScale();
  }

  var onceToasts = {};
  function toastOnce(key, msg, type) {
    if (onceToasts[key]) return;
    onceToasts[key] = true;
    toast(msg, type);
  }

  /* ================================================================== *
   * 4. 渲染
   * ================================================================== */
  /** 全量渲染：重建卡片的全局变量并重绘所有区块 */
  function renderPreview(rebuild) {
    if (!els.stage) return;
    if (rebuild) {
      // 全量重建：编辑器 Tab 与预览 Tab 各有一份卡片，两份都要重建
      var old = els.stage.querySelector('.card-scale');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      var root = R.createCardElement(state.settings);
      var scaler = doc.createElement('div');
      scaler.className = 'card-scale';
      scaler.appendChild(root);
      els.stage.appendChild(scaler);
      rebuildPreviewCard();
    }
    previewCards().forEach(function (root) {
      R.renderCard(state, root);
      R.applyUserCss(state.settings.userCss, root);
    });
    syncTitle();
    fitStage();
    updateEmptyState();
    if (els.blockCount) els.blockCount.textContent = String(state.blocks.length);
    if (els.stage2 && els.stage2Wrap && !els.stage2Wrap.closest('[hidden]')) fitSecondaryStage();
  }

  /** 没有可渲染区块时给一句轻提示（提示在卡片外，导出不会带上） */
  function updateEmptyState() {
    var empty1 = doc.querySelector('[data-role="preview-empty"]');
    var empty2 = doc.querySelector('[data-role="preview-empty-2"]');
    var n1 = els.stage ? els.stage.querySelectorAll('.card-block').length : 0;
    var n2 = els.stage2 ? els.stage2.querySelectorAll('.card-block').length : 0;
    if (empty1) empty1.hidden = n1 > 0;
    if (empty2) empty2.hidden = n2 > 0;
  }

  /** 预览 Tab 里的卡片骨架（与编辑器 Tab 内的是同一个数据对象渲染出的独立 DOM） */
  function rebuildPreviewCard() {
    if (!els.stage2) return;
    els.stage2.textContent = '';
    var root = R.createCardElement(state.settings);
    var scaler = doc.createElement('div');
    scaler.className = 'card-scale';
    scaler.appendChild(root);
    els.stage2.appendChild(scaler);
  }

  /** 取所有预览卡片：编辑器内联预览 + 预览 Tab */
  function previewCards() {
    var list = [];
    if (els.stage) {
      var a = els.stage.querySelector('.card-root');
      if (a) list.push(a);
    }
    if (els.stage2) {
      var b = els.stage2.querySelector('.card-root');
      if (b) list.push(b);
    }
    return list;
  }

  /** 各预览卡片标题文字 */
  function syncTitle() {
    var t = (state && (state.title || state.settings.title)) || '';
    previewCards().forEach(function (root) {
      var title = root.querySelector('.card-title');
      if (title) {
        title.textContent = t;
        title.hidden = state.settings.titleVisible === false;
      }
    });
  }

  /** 预览 Tab 的缩放（与编辑器内联预览各自独立） */
  function fitSecondaryStage() {
    if (!els.stage2Wrap || !els.stage) return;
    var available = els.stage2Wrap.clientWidth;
    if (!available) return;
    var logical = Number(state.settings.width) || 460;
    var style = win.getComputedStyle(els.stage2Wrap);
    var pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    secondaryScale = Math.min(1, Math.max(120, available - pad - 2) / logical);
    applySecondaryScale();
  }

  function applySecondaryScale() {
    if (!els.stage2) return;
    var logical = Number(state.settings.width) || 460;
    els.stage2.style.width = Math.round(logical * secondaryScale * 100) / 100 + 'px';
    var scaler = els.stage2.querySelector('.card-scale');
    if (!scaler) return;
    scaler.style.width = logical + 'px';
    scaler.style.transform = 'scale(' + secondaryScale + ')';
    if (els.zoomLabel2) els.zoomLabel2.textContent = Math.round(secondaryScale * 100) + '%';
    requestAnimationFrame(function () {
      var root = els.stage2.querySelector('.card-root');
      var h = root ? root.getBoundingClientRect().height : 0;
      els.stage2.style.height = Math.ceil(h) + 'px';
    });
  }

  /** 只刷新区块内容（改文字/标签时不重建整体） */
  function renderBlocks() {
    var cards = previewCards();
    if (!cards.length) return renderPreview(true);
    // 复用 renderCard：既刷新内容，也刷新全局 CSS 变量（宽度 / 颜色等即时生效）
    cards.forEach(function (root) { R.renderCard(state, root); });
    fitStage();
    updateEmptyState();
    if (els.stage2 && els.stage2Wrap && !els.stage2Wrap.closest('[hidden]')) fitSecondaryStage();
  }

  /* ================================================================== *
   * 5. 数据修改入口（统一出口）
   * ================================================================== */
  /**
   * update(mutator, opts)
   *  opts.structural 结构变化（增删排序、设置项）→ 重建预览
   *  opts.noSave     不写 localStorage
   *  opts.silent     不推送撤销栈
   */
  function update(mutator, opts) {
    opts = opts || {};
    if (typeof mutator !== 'function') return state;
    var before = opts.silent ? null : D.clone(state);
    try {
      mutator(state);
    } catch (err) {
      showError('操作失败：' + (err && err.message ? err.message : err));
      return state;
    }
    if (opts.structural) renderPreview(false);
    else renderBlocks();
    if (SETTINGS) SETTINGS.sync();
    if (EDITOR) EDITOR.sync();
    syncHeader();
    if (!opts.noSave) scheduleSave();
    if (before) pushHistory(before, !!opts.structural);
    if (opts.tab === 'data' || (els.dataPane && !els.dataPane.hidden)) syncDataArea();
    return state;
  }

  /* ================================================================== *
   * 6. 撤销 / 重做
   * ================================================================== */
  function pushHistory(before, structural) {
    var now = Date.now();
    // 连续的文字输入合并为一步（1.2 秒内）
    if (pendingUndo && pendingUndo.structural === structural && now - pendingUndo.at < 1200) {
      clearTimeout(pendingUndo.timer);
      pendingUndo.at = now;
      pendingUndo.timer = setTimeout(commitUndo, 900);
      return;
    }
    commitUndo();
    pendingUndo = { data: before, structural: structural, at: now, timer: setTimeout(commitUndo, 900) };
  }

  function commitUndo() {
    if (!pendingUndo) return;
    undoStack.push({ data: pendingUndo.data, structural: pendingUndo.structural });
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack.length = 0;
    pendingUndo = null;
    updateUndoButtons();
  }

  function undo() {
    commitUndo();
    if (!undoStack.length) { toast('没有可撤销的操作'); return; }
    var item = undoStack.pop();
    redoStack.push({ data: D.clone(state), structural: item.structural });
    state = item.data;
    renderPreview(true);
    if (SETTINGS) SETTINGS.sync();
    if (EDITOR) EDITOR.render();
    syncHeader();
    scheduleSave();
    updateUndoButtons();
    toast('已撤销');
  }

  function redo() {
    commitUndo();
    if (!redoStack.length) { toast('没有可重做的操作'); return; }
    var item = redoStack.pop();
    undoStack.push({ data: D.clone(state), structural: item.structural });
    state = item.data;
    renderPreview(true);
    if (SETTINGS) SETTINGS.sync();
    if (EDITOR) EDITOR.render();
    syncHeader();
    scheduleSave();
    updateUndoButtons();
    toast('已重做');
  }

  function updateUndoButtons() {
    doc.querySelectorAll('[data-action="undo"]').forEach(function (b) { b.disabled = !undoStack.length && !pendingUndo; });
    doc.querySelectorAll('[data-action="redo"]').forEach(function (b) { b.disabled = !redoStack.length; });
  }

  /* ================================================================== *
   * 7. 持久化（localStorage）
   * ================================================================== */
  function loadOrCreate() {
    var raw = null;
    try {
      raw = win.localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      raw = null;
    }
    if (!raw) return D.createDefaultData();
    try {
      var result = D.normalizeData(raw);
      if (result.warnings.length) toast(result.warnings.join('；'), 'warn');
      return result.data;
    } catch (err) {
      toast('本地保存的数据无法读取，已使用默认数据', 'error');
      return D.createDefaultData();
    }
  }

  /** 检测到旧版存档时提示一次（不会自动读取，保证默认是空白） */
  function noticeOldStorage() {
    var legacy = null;
    try { legacy = win.localStorage.getItem('profileCardGenerator.v1'); } catch (e) { legacy = null; }
    if (!legacy) return;
    setTimeout(function () {
      toast('检测到旧版存档，已跳过并保持空白默认；如需旧内容请用旧版页面导出后再导入', 'warn');
    }, 800);
  }

  function scheduleSave() {
    dirty = true;
    setStatus('未保存');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveNow(true); }, 700);
  }

  /** 写入 localStorage；返回是否成功 */
  function saveNow(silent) {
    clearTimeout(saveTimer);
    if (!storageAvailable) {
      setStatus('无法自动保存', 'error');
      if (!silent) toast('浏览器不允许本地存储，请用「导出数据」备份', 'error');
      return false;
    }
    try {
      state.meta = state.meta || {};
      state.meta.updatedAt = new Date().toISOString();
      win.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      dirty = false;
      lastSavedAt = new Date();
      setStatus('已自动保存 ' + timeText(lastSavedAt));
      return true;
    } catch (err) {
      setStatus('保存失败（空间不足？）', 'error');
      if (!silent) toast('保存失败：' + (err && err.name === 'QuotaExceededError' ? '本地存储空间不足，请减少图片数量或改用导出' : err.message), 'error');
      return false;
    }
  }

  function timeText(d) {
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function setStatus(text, level) {
    if (els.statusText) els.statusText.textContent = text;
    if (els.status) {
      els.status.classList.toggle('is-error', level === 'error');
    }
  }

  function syncHeader() {
    var title = (state && (state.title || state.settings.title)) || '自介条';
    if (els.headerTitle) els.headerTitle.textContent = title;
    doc.title = title + ' · 自介条生成器';
    var t = doc.querySelector('[data-role="doc-title"]');
    if (t && doc.activeElement !== t) t.value = title;
    if (els.dataPane && !els.dataPane.hidden) syncDataArea();
    if (els.blockCount) els.blockCount.textContent = String(state.blocks.length);
  }

  /* ================================================================== *
   * 8. 操作区 / 数据区 / 设置区的按钮
   * ================================================================== */
  function setupActions() {
    doc.addEventListener('click', function (e) {
      var actionEl = e.target.closest && e.target.closest('[data-action]');
      if (!actionEl) return;
      var action = actionEl.getAttribute('data-action');
      // 这些 action 属于其它模块自行处理的，交给各自绑定
      if (action.indexOf('css-') === 0 || action === 'restore-settings' || action === 'reset-all' || action === 'backup-json') return;
      switch (action) {
        case 'undo': e.preventDefault(); undo(); break;
        case 'redo': e.preventDefault(); redo(); break;
        case 'save-now':
          e.preventDefault();
          if (saveNow(false)) toast('已保存到浏览器', 'ok');
          break;
        case 'load-saved': e.preventDefault(); loadSaved(); break;
        case 'export-png': e.preventDefault(); runExport('png'); break;
        case 'export-pdf': e.preventDefault(); runExport('pdf'); break;
        case 'export-html-single': e.preventDefault(); runExport('html-single'); break;
        case 'export-html-folder': e.preventDefault(); runExport('html-folder'); break;
        case 'export-project-zip': e.preventDefault(); runExport('project'); break;
        case 'export-json': e.preventDefault(); download('json'); break;
        case 'import': e.preventDefault(); openImport(); break;
        case 'data-refresh': e.preventDefault(); syncDataArea(); break;
        case 'data-apply': e.preventDefault(); applyDataArea(); break;
        case 'data-copy': e.preventDefault(); copyText(JSON.stringify(state, null, 2)).then(function () { toast('数据已复制', 'ok'); }); break;
        case 'data-download': e.preventDefault(); download('json'); break;
        case 'zoom-in': e.preventDefault(); setSecondaryScale(Math.min(2, secondaryScale + 0.1)); break;
        case 'zoom-out': e.preventDefault(); setSecondaryScale(Math.max(0.2, secondaryScale - 0.1)); break;
        case 'zoom-fit': e.preventDefault(); fitSecondaryStage(); break;
        case 'zoom-100': e.preventDefault(); setSecondaryScale(1); break;
        case 'go-editor': e.preventDefault(); switchTab('editor'); break;
        case 'go-preview': e.preventDefault(); switchTab('preview'); break;
        case 'new-tab-preview': e.preventDefault(); openPreviewWindow(); break;
        default: break;
      }
    });

    var importInput = doc.querySelector('[data-role="import-input"]');
    if (importInput) {
      importInput.addEventListener('change', function () {
        var file = importInput.files && importInput.files[0];
        importInput.value = '';
        if (file) {
          EXPORTER.importFile(file).catch(function (err) {
            showError('导入失败：' + (err && err.message ? err.message : err));
          });
        }
      });
    }

    var dropZone = doc.querySelector('[data-role="import-drop"]');
    if (dropZone) {
      ['dragenter', 'dragover'].forEach(function (ev) {
        dropZone.addEventListener(ev, function (e) { e.preventDefault(); dropZone.classList.add('is-drop'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        dropZone.addEventListener(ev, function (e) {
          e.preventDefault();
          dropZone.classList.remove('is-drop');
          var f = ev === 'drop' && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) EXPORTER.importFile(f).catch(function (err) { showError('导入失败：' + err.message); });
        });
      });
      dropZone.addEventListener('click', function (e) {
        if (e.target.closest('button')) return;
        openImport();
      });
    }

    // 预览区透明背景开关 / 倍数选择（存到本地偏好）
    var prefKey = 'profileCard.exportPrefs';
    var prefs = {};
    try { prefs = JSON.parse(win.localStorage.getItem(prefKey) || '{}'); } catch (e) { prefs = {}; }
    var scaleSel = doc.querySelector('[data-role="png-scale"]');
    var alphaChk = doc.querySelector('[data-role="png-transparent"]');
    if (scaleSel) scaleSel.value = String(prefs.scale || 2);
    if (alphaChk) alphaChk.checked = !!prefs.transparent;
    var savePrefs = function () {
      prefs.scale = scaleSel ? Number(scaleSel.value) : 2;
      prefs.transparent = alphaChk ? !!alphaChk.checked : false;
      try { win.localStorage.setItem(prefKey, JSON.stringify(prefs)); } catch (e) { /* 忽略 */ }
      refreshActionSummary();
    };
    if (scaleSel) scaleSel.addEventListener('change', savePrefs);
    if (alphaChk) alphaChk.addEventListener('change', savePrefs);
    refreshActionSummary();
  }

  function refreshActionSummary() {
    var el = doc.querySelector('[data-role="preview-meta"]');
    if (!el || !state) return;
    var w = Number(state.settings.width) || 460;
    var root = els.stage && els.stage.querySelector('.card-root');
    var h = root ? root.offsetHeight : 0;
    var text = '预览尺寸：' + w + ' × ' + h + ' px';
    doc.querySelectorAll('[data-role="preview-meta"]').forEach(function (n) { n.textContent = text; });
  }

  function loadSaved() {
    var raw = null;
    try { raw = win.localStorage.getItem(STORAGE_KEY); } catch (e) { raw = null; }
    if (!raw) { toast('浏览器里还没有保存过数据', 'warn'); return; }
    if (!win.confirm('读取浏览器里保存的数据？当前未保存的修改会被覆盖。')) return;
    try {
      var result = D.normalizeData(raw);
      state = result.data;
      undoStack.length = 0;
      redoStack.length = 0;
      renderPreview(true);
      if (EDITOR) EDITOR.render();
      if (SETTINGS) SETTINGS.sync();
      syncHeader();
      updateUndoButtons();
      toast('已读取保存的数据' + (result.warnings.length ? '（' + result.warnings.length + ' 处提示）' : ''), 'ok');
    } catch (err) {
      showError('读取失败：' + err.message);
    }
  }

  /* ================================================================== *
   * 9. 导出 / 导入
   * ================================================================== */
  function runExport(kind) {
    var scaleSel = doc.querySelector('[data-role="png-scale"]');
    var alphaChk = doc.querySelector('[data-role="png-transparent"]');
    var task;
    switch (kind) {
      case 'png':
        task = EXPORTER.exportPng({
          scale: scaleSel ? Number(scaleSel.value) || 2 : 2,
          transparent: alphaChk ? !!alphaChk.checked : false
        });
        break;
      case 'pdf': task = EXPORTER.exportPdf(); break;
      case 'html-single': task = EXPORTER.exportHtmlSingle(); break;
      case 'html-folder': task = EXPORTER.exportHtmlFolder(); break;
      case 'project': task = EXPORTER.exportProjectZip(); break;
      default: return;
    }
    Promise.resolve(task).catch(function (err) {
      showError('导出失败：' + (err && err.message ? err.message : err));
    });
  }

  function openImport() {
    var input = doc.querySelector('[data-role="import-input"]');
    if (input) input.click();
  }

  /** 把外部数据导入为当前数据 */
  function importData(raw, fileName) {
    var result = D.normalizeData(raw);
    if (!result.data.blocks.length && !win.confirm('导入的数据里没有任何区块，仍然导入吗？')) {
      toast('已取消导入');
      return;
    }
    var before = D.clone(state);
    state = result.data;
    renderPreview(true);
    if (EDITOR) EDITOR.render();
    if (SETTINGS) SETTINGS.sync();
    syncHeader();
    pushHistory(before, true);
    commitUndo();
    saveNow(true);
    toast('已导入' + (fileName ? '：' + fileName : '') + (result.warnings.length ? '（' + result.warnings.length + ' 条提示）' : ''), 'ok');
    switchTab('editor');
  }

  /* ================================================================== *
   * 10. 下载 / 剪贴板 / 图片处理
   * ================================================================== */
  function downloadBlob(blob, filename) {
    var url = win.URL.createObjectURL(blob);
    var a = doc.createElement('a');
    a.href = url;
    a.download = filename || 'download';
    a.rel = 'noopener';
    a.style.display = 'none';
    doc.body.appendChild(a);
    a.click();
    setTimeout(function () {
      try { URL.revokeObjectURL(url); } catch (e) { /* 忽略 */ }
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 1500);
  }

  function download(kind, filename) {
    var text = JSON.stringify(state, null, 2);
    var name = filename || String(state.title || '自介条').replace(/[\\/:*?"<>|\s]+/g, '_') + '_数据.json';
    downloadBlob(new Blob([text], { type: 'application/json;charset=utf-8' }), name);
    toast('JSON 数据已导出', 'ok');
  }

  /** 复制文本：优先 Clipboard API，失败回退 execCommand */
  function copyText(text) {
    return new Promise(function (resolve) {
      if (win.navigator && win.navigator.clipboard && win.isSecureContext && typeof win.navigator.clipboard.writeText === 'function') {
        win.navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () {
          resolve(legacyCopy(text));
        });
        return;
      }
      resolve(legacyCopy(text));
    });
  }

  function legacyCopy(text) {
    try {
      var ta = doc.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      doc.body.appendChild(ta);
      ta.select();
      var ok = doc.execCommand('copy');
      doc.body.removeChild(ta);
      if (!ok) throw new Error('copy failed');
      return true;
    } catch (e) {
      toast('复制失败，请手动选择文本复制', 'error');
      return false;
    }
  }

  /**
   * 读取图片文件：按最长边压缩，返回 { dataUrl, w, h, origW, origH, compressed }
   * 优先输出 webp（体积小），不支持时回退 PNG / JPEG。
   */
  function readImageFile(file, opts) {
    opts = opts || {};
    var maxSide = opts.maxSide || D.IMAGE_MAX_SIDE;
    return new Promise(function (resolve, reject) {
      if (!file) return reject(new Error('没有选择文件'));
      if (!/^image\//.test(file.type) && !/\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(file.name || '')) {
        return reject(new Error('不是图片文件'));
      }
      var reader = new win.FileReader();
      reader.onerror = function () { reject(new Error('读取文件失败')); };
      reader.onload = function () {
        var src = String(reader.result);
        var img = new win.Image();
        img.onerror = function () {
          // SVG 等无法解码时直接使用原始 data URL
          if (/^data:image\/svg/i.test(src)) return resolve({ dataUrl: src, w: maxSide, h: maxSide, origW: maxSide, origH: maxSide, compressed: false });
          reject(new Error('图片无法解码，请换一张'));
        };
        img.onload = function () {
          var ow = img.naturalWidth || img.width;
          var oh = img.naturalHeight || img.height;
          if (!ow || !oh) {
            return resolve({ dataUrl: src, w: 0, h: 0, origW: ow, origH: oh, compressed: false });
          }
          var ratio = Math.min(1, maxSide / Math.max(ow, oh));
          // 小图且已是 webp / 小尺寸 png 时不必重编码
          if (ratio === 1 && /^data:image\/(webp|gif)/i.test(src)) {
            return resolve({ dataUrl: src, w: ow, h: oh, origW: ow, origH: oh, compressed: false });
          }
          var w = Math.max(1, Math.round(ow * ratio));
          var h = Math.max(1, Math.round(oh * ratio));
          try {
            var canvas = doc.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            var ctx = canvas.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, w, h);
            var out = canvas.toDataURL('image/webp', 0.9);
            if (!/^data:image\/webp/i.test(out)) {
              out = canvas.toDataURL('image/png');
            }
            resolve({ dataUrl: out, w: w, h: h, origW: ow, origH: oh, compressed: (ratio < 1) || out.length < src.length });
          } catch (err) {
            resolve({ dataUrl: src, w: ow, h: oh, origW: ow, origH: oh, compressed: false });
          }
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    });
  }

  /* ================================================================== *
   * 11. 预览点击 → 编辑器定位
   * ================================================================== */
  function onPreviewClick(info) {
    if (!info || !info.blockId) return;
    if (EDITOR) EDITOR.select(info.blockId, info.tagId || null);
    if (els.stage2 && R) R.highlight(els.stage2, info.blockId, info.tagId);
    switchTab('editor');
    focusEditor(info.blockId);
  }

  function focusEditor(blockId) {
    if (!blockId || !els.editorPane) return;
    requestAnimationFrame(function () {
      var card = els.editorPane.querySelector('[data-block-card="' + blockId + '"]');
      if (card && typeof card.scrollIntoView === 'function') {
        try { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err) { /* 忽略 */ }
      }
    });
  }

  /* ================================================================== *
   * 12. 数据区
   * ================================================================== */
  function syncDataArea() {
    if (!els.dataArea) return;
    var focused = doc.activeElement === els.dataArea;
    if (!focused) els.dataArea.value = JSON.stringify(state, null, 2);
    if (els.dataSummary) {
      var s = D.summarize(state);
      els.dataSummary.textContent = '';
      [
        ['区块', s.blocks], ['显示中', s.visible], ['宽度', s.width + 'px'],
        ['标签', countTags()], ['图片', countImages()]
      ].forEach(function (pair) {
        var chip = doc.createElement('span');
        chip.className = 'chip';
        var b = doc.createElement('b');
        b.textContent = String(pair[1]);
        chip.appendChild(doc.createTextNode(pair[0] + ' '));
        chip.appendChild(b);
        els.dataSummary.appendChild(chip);
      });
    }
  }

  function countTags() {
    var n = 0;
    state.blocks.forEach(function (b) { n += (b.tags || []).length; });
    return n;
  }

  function countImages() {
    var n = 0;
    state.blocks.forEach(function (b) { if (b.image) n++; });
    if (state.settings.bgImage) n++;
    return n;
  }

  function applyDataArea() {
    if (!els.dataArea) return;
    var text = els.dataArea.value;
    if (!win.confirm('用文本框里的 JSON 替换当前数据？')) return;
    try {
      importData(text, '文本框');
      syncDataArea();
    } catch (err) {
      showError(err.message || String(err));
    }
  }

  /* ================================================================== *
   * 13. 遮罩 / 提示 / 错误
   * ================================================================== */
  function setupOverlay() {
    if (!els.overlay) return;
    els.overlay.addEventListener('click', function (e) {
      if (e.target === els.overlay) e.stopPropagation();
    });
  }

  /** 显示加载遮罩，task 完成后自动关闭 */
  function withBusy(text, task) {
    busyCount++;
    showBusy(text);
    return Promise.resolve().then(task).then(function (v) {
      hideBusy();
      return v;
    }, function (err) {
      hideBusy();
      throw err;
    });
  }

  function showBusy(text) {
    if (!els.overlay) return;
    if (els.overlayText) els.overlayText.textContent = text || '处理中…';
    els.overlay.classList.add('is-open');
    els.overlay.setAttribute('aria-hidden', 'false');
  }

  function hideBusy() {
    busyCount = Math.max(0, busyCount - 1);
    if (busyCount > 0 || !els.overlay) return;
    els.overlay.classList.remove('is-open');
    els.overlay.setAttribute('aria-hidden', 'true');
  }

  var toastTimer = {};
  function toast(msg, type) {
    if (!els.toastHost) return;
    els.toastHost.classList.add('is-active');
    var node = doc.createElement('div');
    node.className = 'toast' + (type ? ' toast--' + type : '');
    node.textContent = msg;
    els.toastHost.appendChild(node);
    var life = type === 'error' ? 4600 : 2400;
    setTimeout(function () {
      node.classList.add('is-out');
      setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
        if (!els.toastHost.children.length) els.toastHost.classList.remove('is-active');
      }, 260);
    }, life);
  }

  function showError(msg) {
    toast(msg, 'error');
    if (win.console) win.console.error('[自介条] ' + msg);
  }

  /* ================================================================== *
   * 14. 快捷键
   * ================================================================== */
  function setupShortcuts() {
    doc.addEventListener('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      var inField = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
      if (mod && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (saveNow(false)) toast('已保存到浏览器', 'ok');
        return;
      }
      if (mod && e.key.toLowerCase() === 'z' && !inField) {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y' && !inField) {
        e.preventDefault();
        redo();
        return;
      }
      if (e.key === 'Escape') {
        commitUndo();
      }
    });
  }

  /* ================================================================== *
   * 15. 预览窗口（只放卡片，供截图/查看）
   * ================================================================== */
  function openPreviewWindow() {
    var card = els.stage && els.stage.querySelector('.card-root');
    if (!card) return;
    var css = doc.getElementById('app-css');
    var html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + R.esc(state.title || '自介条') + '</title>' +
      '<style>' + (css ? css.textContent : '') +
      'html,body{margin:0;min-height:100%;}body{background:#f2f0f6;display:flex;justify-content:center;padding:24px 12px;}' +
      '.card-root{box-shadow:0 14px 38px -20px rgba(70,40,110,.45);}</style></head><body>' +
      card.outerHTML + '</body></html>';
    var blob = new win.Blob([html], { type: 'text/html;charset=utf-8' });
    var url = win.URL.createObjectURL(blob);
    var w = win.open(url, '_blank');
    if (!w) toast('浏览器拦截了新窗口，请允许弹窗', 'warn');
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  /* ================================================================== *
   * 16. 导出相关状态标记（标记卡片正在截图，去掉界面干扰）
   * ================================================================== */
  function setExporting(on) {
    doc.documentElement.classList.toggle('is-exporting', !!on);
    if (on) {
      var root = els.stage && els.stage.querySelector('.card-root');
      if (root) {
        // 暂停卡片内的过渡动画，保证截图稳定
        root.classList.add('is-capturing');
      }
    } else {
      var r2 = els.stage && els.stage.querySelector('.card-root');
      if (r2) r2.classList.remove('is-capturing');
    }
  }

  /* ================================================================== *
   * 17. 对外接口
   * ================================================================== */
  function getData() { return state; }
  function getStage() { return els.stage; }

  function debounce(fn, ms) {
    var t = null;
    return function () {
      clearTimeout(t);
      var args = arguments;
      t = setTimeout(function () { fn.apply(null, args); }, ms);
    };
  }

  /** 暴露少量接口，便于调试和自动测试 */
  function exposeDebug() {
    win.cardApp = {
      getData: getData,
      update: update,
      undo: undo,
      redo: redo,
      saveNow: saveNow,
      renderPreview: renderPreview,
      switchTab: switchTab,
      toast: toast,
      importData: importData,
      readImageFile: readImageFile,
      export: runExport
    };
  }

  // 离开页面前把未保存的修改写掉
  win.addEventListener('beforeunload', function () {
    if (dirty) {
      clearTimeout(saveTimer);
      try {
        win.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (e) { /* 忽略 */ }
    }
  });

  /* ================================================================== *
   * 18. 对外导出的模块 API（供 editor/settings/export 调用）
   * ================================================================== */
  win.CardMain = {
    getData: getData,
    getStage: getStage,
    update: update,
    toast: toast,
    showError: showError,
    withBusy: withBusy,
    switchTab: switchTab,
    saveNow: saveNow,
    download: download,
    downloadBlob: downloadBlob,
    copyText: copyText,
    readImageFile: readImageFile,
    importData: importData,
    setStageScale: setStageScale,
    fitStage: fitStage,
    setExporting: setExporting,
    insertUserCss: function (text) { if (SETTINGS) SETTINGS.insertUserCss(text); },
    undo: undo,
    redo: redo
  };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
