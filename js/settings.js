/*!
 * 自介条生成器 · js/settings.js
 * 设置区：简单全局修改（宽度、背景、字体、字号、颜色、圆角、间距、对齐…）、
 * 高级 CSS 编辑器（带行号 + 简易高亮 + 语法校验）、标题与恢复/重置。
 *
 * 用户 CSS 约定：
 *  - 只作为「用户样式」保存在数据里（settings.userCss），不改动核心代码；
 *  - 由 CardRender 以 <style id="card-user-css"> 注入到卡片 DOM 的最末尾，优先级最高；
 *  - 语法出错时只在编辑器里提示，不会让页面崩溃。
 */
(function (global, factory) {
  var inBrowser = typeof global !== 'undefined' && typeof global.document !== 'undefined';
  var api = factory(inBrowser ? global : null);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.CardSettings = api;
})(typeof window !== 'undefined' ? window : this, function (win) {
  'use strict';

  var doc = win ? win.document : null;
  var D = win && win.CardData;
  var R = win && win.CardRender;
  var MAIN = win && win.CardMain;

  var els = {};
  var options = {};
  var bound = false;
  var syncing = false;
  var lintTimer = null;

  /** 用户 CSS 示例（一键插入用） */
  var SAMPLE_CSS = [
    '/* 用户 CSS：最后注入，优先级最高。可用变量 --width / --accent / --font-size 等 */',
    '/* 例：让每个区块像一张小卡片 */',
    '.card-block {',
    '  box-shadow: 0 4px 14px rgba(80, 60, 140, .10);',
    '}',
    '',
    '/* 例：把某个区块（选择器可在编辑器里复制）改成粉色底 */',
    '/* [data-block-id="blk-xxxxx"] { background: #ffe4f0; } */',
    '',
    '/* 例：标签圆角更大 */',
    '.card-tag { border-radius: 999px; }'
  ].join('\n');

  /* ------------------------------------------------------------------ *
   * 挂载
   * ------------------------------------------------------------------ */
  function mount(root, opts) {
    els.root = root;
    options = Object.assign({}, options, opts || {});
    var $ = function (sel) { return root.querySelector(sel); };
    els.form = $('[data-role="settings-form"]');
    els.fields = {};
    root.querySelectorAll('[data-setting]').forEach(function (n) {
      els.fields[n.getAttribute('data-setting')] = n;
    });
    els.bg2Row = $('[data-role="bg-color2-row"]');
    els.angleRow = $('[data-role="bg-angle-row"]');
    els.bgImageRow = $('[data-role="bg-image-row"]');
    els.bgImageApply = $('[data-role="bg-image-apply"]');
    els.bgImageClear = $('[data-role="bg-image-clear"]');
    els.bgImageDrop = $('[data-role="bg-image-drop"]');
    els.bgPick = $('[data-role="bg-pick"]');
    els.fontSelect = $('[data-setting="fontFamily"]');
    if (els.fontSelect && !els.fontSelect.options.length) {
      // 字体选项来自 data.js（只用系统字体，保证离线）
      D.FONT_OPTIONS.forEach(function (f) {
        var op = doc.createElement('option');
        op.value = f.id;
        op.textContent = f.name;
        els.fontSelect.appendChild(op);
      });
    }
    els.userCssInput = $('[data-role="user-css-input"]');
    els.userCssGutter = $('[data-role="user-css-gutter"]');
    els.userCssHl = $('[data-role="user-css-highlight"]');
    els.userCssScroll = $('[data-role="user-css-scroll"]');
    els.userCssArea = $('.code-editor');
    if (!els.codeInput) initCodeEditor();
    bind();
    sync();
  }

  function notify(msg, type) {
    if (typeof options.notify === 'function') options.notify(msg, type);
  }

  function data() {
    return MAIN ? MAIN.getData() : null;
  }

  function change(mutator, opts) {
    if (!MAIN) return;
    return MAIN.update(mutator, opts || {});
  }

  /* ------------------------------------------------------------------ *
   * 绑定简单设置
   * ------------------------------------------------------------------ */
  var TEXT_SETTINGS = ['bgColor', 'bgColor2', 'textColor', 'blockBg', 'blockBorder', 'tagBg', 'tagTextColor', 'tagPadding'];
  var NUMBER_SETTINGS = ['width', 'fontSize', 'radius', 'blockRadius', 'padding', 'blockGap', 'tagGap', 'bgAngle', 'tagRadius'];
  var SELECT_SETTINGS = ['fontFamily', 'align', 'bgType', 'bgFit', 'titleAlign'];
  var BOOL_SETTINGS = ['titleVisible'];

  function bind() {
    if (bound) return;
    bound = true;

    // 文本 / 颜色 / 数值 / 下拉：input 与 change 都实时生效
    TEXT_SETTINGS.concat(NUMBER_SETTINGS).forEach(function (key) {
      var node = els.fields[key];
      if (!node) return;
      var handler = function () {
        if (syncing) return;
        var v = node.value;
        if (NUMBER_SETTINGS.indexOf(key) >= 0) v = clampNumber(key, v);
        change(function (d) { d.settings[key] = v; });
        if (NUMBER_SETTINGS.indexOf(key) >= 0) updateOutputs();
      };
      node.addEventListener('input', handler);
      node.addEventListener('change', handler);
    });

    SELECT_SETTINGS.forEach(function (key) {
      var node = els.fields[key];
      if (!node) return;
      node.addEventListener('change', function () {
        if (syncing) return;
        var v = node.value;
        change(function (d) { d.settings[key] = v; }, { structural: true });
        applyRows();
      });
    });

    BOOL_SETTINGS.forEach(function (key) {
      var node = els.fields[key];
      if (!node) return;
      node.addEventListener('change', function () {
        if (syncing) return;
        var v = !!node.checked;
        change(function (d) { d.settings[key] = v; }, { structural: true });
      });
    });

    // 标题文字：全局标题与顶部标题栏共用一份
    var titleInput = els.root.querySelector('[data-role="doc-title"]');
    if (titleInput) {
      var titleTyping = false;
      titleInput.addEventListener('compositionstart', function () { titleTyping = true; });
      titleInput.addEventListener('compositionend', function () { titleTyping = false; });
      titleInput.addEventListener('input', function () {
        if (titleTyping || syncing) return;
        var v = titleInput.value;
        change(function (d) { d.title = v; d.settings.title = v; }, { structural: true });
      });
    }

    // 百分比输出
    if (els.form) {
      els.form.addEventListener('input', function () { updateOutputs(); });
    }

    // 对齐方式分段按钮
    var alignSeg = els.root.querySelector('[data-role="align-seg"]');
    if (alignSeg) {
      alignSeg.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('button[data-align]');
        if (!b) return;
        var v = b.getAttribute('data-align');
        change(function (d) { d.settings.align = v; }, { structural: true });
        sync();
      });
    }

    // 背景图片：上传 / 拖拽 / 清除
    if (els.bgPick) {
      var fileInput = doc.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*';
      fileInput.style.display = 'none';
      els.root.appendChild(fileInput);
      els.bgPick.addEventListener('click', function () { fileInput.click(); });
      fileInput.addEventListener('change', function () {
        readBackground(fileInput.files && fileInput.files[0]);
        fileInput.value = '';
      });
      if (els.bgImageDrop) {
        ['dragenter', 'dragover'].forEach(function (ev) {
          els.bgImageDrop.addEventListener(ev, function (e) { e.preventDefault(); els.bgImageDrop.classList.add('is-drop'); });
        });
        ['dragleave', 'drop'].forEach(function (ev) {
          els.bgImageDrop.addEventListener(ev, function (e) {
            e.preventDefault();
            els.bgImageDrop.classList.remove('is-drop');
            if (ev === 'drop' && e.dataTransfer) readBackground(e.dataTransfer.files && e.dataTransfer.files[0]);
          });
        });
      }
    }
    if (els.bgImageClear) {
      els.bgImageClear.addEventListener('click', function () {
        change(function (d) {
          d.settings.bgImage = '';
          if (d.settings.bgType === 'image') d.settings.bgType = 'gradient';
        }, { structural: true });
        sync();
        notify('已清除背景图片');
      });
    }

    // 高级 CSS 编辑器
    bindCodeEditor();

    // 恢复默认设置 / 重置所有数据
    var restore = els.root.querySelector('[data-action="restore-settings"]');
    if (restore) {
      restore.addEventListener('click', function () {
        if (!win.confirm('把「设置」恢复为默认值？区块内容和用户 CSS 也会一并恢复。')) return;
        change(function (d) {
          d.settings = D.clone(D.DEFAULT_SETTINGS);
          d.title = d.settings.title;
        }, { structural: true });
        sync();
        notify('设置已恢复默认', 'ok');
      });
    }
    var resetAll = els.root.querySelector('[data-action="reset-all"]');
    if (resetAll) {
      resetAll.addEventListener('click', function () {
        if (!win.confirm('确定重置所有数据？所有区块、设置、高级 CSS 都会被清空，只能通过之前导出的备份恢复。')) return;
        if (!win.confirm('再次确认：真的要重置所有数据吗？')) return;
        change(function (d) {
          var fresh = D.createDefaultData();
          d.blocks = fresh.blocks;
          d.settings = fresh.settings;
          d.title = fresh.title;
        }, { structural: true, reset: true });
        sync();
        notify('已重置为默认数据', 'ok');
      });
    }
    var exportBackup = els.root.querySelector('[data-action="backup-json"]');
    if (exportBackup) {
      exportBackup.addEventListener('click', function () {
        if (MAIN) MAIN.download('json');
      });
    }
  }

  function clampNumber(key, v) {
    var n = Number(v);
    if (!isFinite(n)) {
      var def = D.DEFAULT_SETTINGS[key];
      return typeof def === 'number' ? def : 0;
    }
    var ranges = {
      width: [240, 1200],
      fontSize: [8, 40],
      radius: [0, 80],
      blockRadius: [0, 60],
      padding: [0, 72],
      blockGap: [0, 64],
      tagGap: [0, 40],
      bgAngle: [0, 360],
      tagRadius: [0, 40]
    };
    var r = ranges[key];
    if (r) n = Math.max(r[0], Math.min(r[1], n));
    return Math.round(n);
  }

  function updateOutputs() {
    if (!els.form) return;
    els.form.querySelectorAll('output[data-out]').forEach(function (o) {
      var key = o.getAttribute('data-out');
      var field = els.fields[key];
      if (field) o.textContent = field.value + (key === 'bgAngle' ? '°' : '');
    });
  }

  /** 按背景类型显示/隐藏相关行 */
  function applyRows() {
    var d = data();
    var type = (d && d.settings.bgType) || 'gradient';
    if (els.bg2Row) els.bg2Row.hidden = type !== 'gradient';
    if (els.angleRow) els.angleRow.hidden = type !== 'gradient';
    if (els.bgImageRow) els.bgImageRow.hidden = type !== 'image';
  }

  /** 读取背景图片（自动压缩），设置到 bgImage */
  function readBackground(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      notify('请选择图片文件', 'error');
      return;
    }
    if (!MAIN) return;
    MAIN.readImageFile(file, { maxSide: 1600 }).then(function (res) {
      change(function (d) {
        d.settings.bgImage = res.dataUrl;
        d.settings.bgType = 'image';
      }, { structural: true });
      sync();
      notify(res.compressed ? '背景图片已压缩并应用' : '背景图片已应用', 'ok');
    }).catch(function (err) {
      notify('背景图片读取失败：' + (err && err.message ? err.message : err), 'error');
    });
  }

  /* ------------------------------------------------------------------ *
   * 同步界面（数据 → 表单）
   * ------------------------------------------------------------------ */
  function sync() {
    var d = data();
    if (!d || !els.root) return;
    syncing = true;
    var s = d.settings;
    // 文本设置：只更新未聚焦的输入，避免打断输入
    TEXT_SETTINGS.concat(NUMBER_SETTINGS, SELECT_SETTINGS).forEach(function (key) {
      var node = els.fields[key];
      if (!node || doc.activeElement === node) return;
      node.value = s[key] == null ? '' : s[key];
    });
    BOOL_SETTINGS.forEach(function (key) {
      var node = els.fields[key];
      if (node) node.checked = !!s[key];
    });
    var alignSeg = els.root.querySelector('[data-role="align-seg"]');
    if (alignSeg) {
      alignSeg.querySelectorAll('button[data-align]').forEach(function (b) {
        b.setAttribute('aria-pressed', String(b.getAttribute('data-align') === (s.align || 'left')));
      });
    }
    updateOutputs();
    applyRows();
    if (els.codeInput && doc.activeElement !== els.codeInput) {
      els.codeInput.value = s.userCss || '';
      refreshCodeHighlights();
    }
    syncing = false;
  }

  /* ------------------------------------------------------------------ *
   * 高级 CSS 编辑器（带行号 + 简易高亮；CodeMirror 无法离线引入故自建）
   * ------------------------------------------------------------------ */
  function initCodeEditor() {
    if (!els.userCssInput) return;
    els.codeInput = els.userCssInput;
  }

  function bindCodeEditor() {
    if (!els.userCssInput || els.userCssInput.__bound) return;
    els.userCssInput.__bound = true;
    var input = els.userCssInput;

    var schedule = function () {
      clearTimeout(lintTimer);
      lintTimer = setTimeout(function () {
        refreshCodeHighlights();
        applyCss();
        updateLineStatus();
        lintCss(false);
      }, 220);
    };
    input.addEventListener('input', schedule);
    input.addEventListener('scroll', function () {
      if (els.userCssHl) {
        els.userCssHl.parentNode.scrollTop = input.scrollTop;
        els.userCssHl.parentNode.scrollLeft = input.scrollLeft;
      }
      if (els.userCssGutter) els.userCssGutter.style.transform = 'translateY(-' + (input.scrollTop - 8) + 'px)';
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Tab') {
        e.preventDefault();
        var start = input.selectionStart;
        var end = input.selectionEnd;
        var val = input.value;
        if (e.shiftKey) {
          // 减少缩进
          var lineStart = val.lastIndexOf('\n', start - 1) + 1;
          var chunk = val.slice(lineStart, end);
          var dedented = chunk.replace(/^  /gm, '');
          var removed = chunk.length - dedented.length;
          input.value = val.slice(0, lineStart) + dedented + val.slice(end);
          var pos = Math.max(lineStart, start - Math.min(removed, start - lineStart));
          input.setSelectionRange(pos, pos + dedented.length - (start - lineStart));
        } else {
          input.value = val.slice(0, start) + '  ' + val.slice(end);
          input.setSelectionRange(start + 2, start + 2);
        }
        schedule();
        e.stopPropagation();
      }
      if (e.key === 'Enter') {
        // 简单的自动缩进：上一行以 { 结尾则下一行多缩进两格
        var s = input.selectionStart;
        var lineStart = input.value.lastIndexOf('\n', s - 1) + 1;
        var line = input.value.slice(lineStart, s);
        var indent = (line.match(/^\s*/) || [''])[0];
        if (/\{\s*$/.test(line)) indent += '  ';
        if (input.selectionStart === input.selectionEnd) {
          var before = input.value.slice(0, s);
          var after = input.value.slice(s);
          if (/\{\s*$/.test(line) && /^\s*\}/.test(after)) {
            e.preventDefault();
            input.value = before + '\n' + indent + '\n' + (line.match(/^\s*/) || [''])[0] + after;
            var caret = before.length + 1 + indent.length;
            input.setSelectionRange(caret, caret);
            schedule();
          }
        }
      }
    });

    var lt = els.root.querySelector('[data-action="css-lint"]');
    if (lt) lt.addEventListener('click', function () { lintCss(true); });
    var sample = els.root.querySelector('[data-action="css-sample"]');
    if (sample) sample.addEventListener('click', function () {
      if (input.value.trim() && !win.confirm('插入示例会覆盖当前内容，继续？')) return;
      input.value = SAMPLE_CSS;
      refreshCodeHighlights();
      applyCss();
      notify('已插入示例，可自行修改', 'ok');
    });
    var clearBtn = els.root.querySelector('[data-action="css-clear"]');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      if (!input.value.trim()) return;
      if (!win.confirm('清空用户 CSS？')) return;
      input.value = '';
      refreshCodeHighlights();
      applyCss();
      notify('已清空用户 CSS');
    });
    var copyBtn = els.root.querySelector('[data-action="css-copy"]');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      if (MAIN && MAIN.copyText) MAIN.copyText(input.value).then(function () { notify('已复制 CSS', 'ok'); });
    });
  }

  /** 行号与高亮 */
  function refreshCodeHighlights() {
    var input = els.codeInput;
    if (!input) return;
    var text = input.value;
    var lines = text.split('\n').length;
    if (els.userCssGutter) {
      var arr = [];
      for (var i = 1; i <= lines; i++) arr.push(i);
      els.userCssGutter.textContent = arr.join('\n');
    }
    if (els.userCssHl) {
      els.userCssHl.innerHTML = highlightCss(text) + '\n';
      els.userCssArea.style.height = 'auto';
      var h = Math.max(200, Math.min(520, input.scrollHeight + 16));
      els.userCssScroll.style.height = h + 'px';
      input.style.height = (els.userCssHl.scrollHeight) + 'px';
    }
  }

  /** 简陋但够用的 CSS 高亮（注释、选择器、属性、值、字符串、数字、@规则） */
  function highlightCss(css) {
    var out = [];
    var i = 0;
    var n = css.length;
    var esc = R && R.esc ? R.esc : function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var inBlock = false;
    var afterColon = false;
    while (i < n) {
      var ch = css[i];
      // 注释
      if (ch === '/' && css[i + 1] === '*') {
        var end = css.indexOf('*/', i + 2);
        end = end < 0 ? n : end + 2;
        out.push('<span class="tok-com">' + esc(css.slice(i, end)) + '</span>');
        i = end;
        continue;
      }
      if (ch === '"' || ch === "'") {
        var j = i + 1;
        while (j < n && css[j] !== ch) {
          if (css[j] === '\\') j++;
          j++;
        }
        j = Math.min(n, j + 1);
        out.push('<span class="tok-str">' + esc(css.slice(i, j)) + '</span>');
        i = j;
        continue;
      }
      if (ch === '{') {
        out.push('<span class="tok-punc">{</span>');
        inBlock = true;
        afterColon = false;
        i++;
        continue;
      }
      if (ch === '}') {
        out.push('<span class="tok-punc">}</span>');
        inBlock = false;
        afterColon = false;
        i++;
        continue;
      }
      if (ch === ';') {
        out.push('<span class="tok-punc">;</span>');
        afterColon = false;
        i++;
        continue;
      }
      if (ch === ':' && inBlock) {
        out.push('<span class="tok-punc">:</span>');
        afterColon = true;
        i++;
        continue;
      }
      if (ch === '@') {
        var m = /^@[-\w]+/.exec(css.slice(i));
        var token = m ? m[0] : '@';
        out.push('<span class="tok-at">' + esc(token) + '</span>');
        i += token.length;
        continue;
      }
      if (ch === '-' && css[i + 1] === '-') {
        var mv = /^--[-\w]+\s*/.exec(css.slice(i));
        out.push('<span class="tok-var">' + esc(mv ? mv[0] : '-') + '</span>');
        i += mv ? mv[0].length : 1;
        continue;
      }
      if (/\d/.test(ch) || (ch === '.' && /\d/.test(css[i + 1] || ''))) {
        var mn = /^[0-9.]+[a-z%]*/i.exec(css.slice(i));
        if (mn) {
          out.push('<span class="tok-num">' + esc(mn[0]) + '</span>');
          i += mn[0].length;
          continue;
        }
      }
      if (/[A-Za-z_#.\[]/.test(ch)) {
        var word = /^[^\s{};:,]+/.exec(css.slice(i));
        var w = word ? word[0] : ch;
        // 属性名 vs 选择器
        if (inBlock && !afterColon && /^[-\w]+$/.test(w) && css.slice(i + w.length).match(/^\s*:/)) {
          out.push('<span class="tok-prop">' + esc(w) + '</span>');
        } else if (inBlock && afterColon) {
          if (/^#([0-9a-f]{3}|[0-9a-f]{6})\b/i.test(w)) out.push('<span class="tok-color">' + esc(w) + '</span>');
          else if (w === '!important') out.push('<span class="tok-imp">' + esc(w) + '</span>');
          else if (w === '!') out.push('<span class="tok-punc">!</span>');
          else out.push('<span class="tok-val">' + esc(w) + '</span>');
        } else {
          out.push('<span class="tok-sel">' + esc(w) + '</span>');
        }
        i += w.length;
        continue;
      }
      out.push(esc(ch));
      i++;
    }
    return out.join('');
  }

  function updateLineStatus() {
    var st = els.root.querySelector('[data-role="css-lines"]');
    if (!st || !els.codeInput) return;
    var v = els.codeInput.value;
    st.textContent = v.split('\n').length + ' 行 · ' + v.length + ' 字符';
  }

  /** 写入数据（用户样式只保存，不改核心代码） */
  function applyCss() {
    var input = els.codeInput;
    if (!input || !MAIN) return;
    var v = input.value;
    var d = data();
    if (!d) return;
    if (d.settings.userCss !== v) {
      change(function (dd) { dd.settings.userCss = v; });
    }
    if (R) R.applyUserCss(v);
    lintCss(false);
  }

  /* ------------------------------------------------------------------ *
   * CSS 语法校验
   * ------------------------------------------------------------------ */

  /** 定位错误所在行（1 起） */
  function lineOf(text, index) {
    return text.slice(0, index).split('\n').length;
  }

  /** 简易 CSS 校验：括号配对、注释未闭合、样式方块未闭合、声明缺少冒号 */
  function lintCssText(text) {
    var errors = [];
    if (!text || !text.trim()) return errors;
    var stack = [];
    var i = 0;
    var n = text.length;
    while (i < n) {
      var ch = text[i];
      if (ch === '/' && text[i + 1] === '*') {
        var end = text.indexOf('*/', i + 2);
        if (end < 0) {
          errors.push({ line: lineOf(text, i), message: '注释没有闭合：缺少 */' });
          break;
        }
        i = end + 2;
        continue;
      }
      if (ch === '"' || ch === "'") {
        var j = i + 1;
        var closed = false;
        while (j < n) {
          if (text[j] === '\\') { j += 2; continue; }
          if (text[j] === ch) { closed = true; break; }
          if (text[j] === '\n') break;
          j++;
        }
        if (!closed) errors.push({ line: lineOf(text, i), message: '字符串没有闭合：缺少 ' + ch });
        i = j + 1;
        continue;
      }
      if (ch === '{') {
        stack.push({ index: i, line: lineOf(text, i) });
        i++;
        continue;
      }
      if (ch === '}') {
        if (!stack.length) {
          errors.push({ line: lineOf(text, i), message: '多余的 }：前面没有对应的 {' });
        } else {
          stack.pop();
        }
        i++;
        continue;
      }
      i++;
    }
    stack.forEach(function (s) {
      errors.push({ line: s.line, message: '{ 没有闭合：缺少 }' });
    });
    return errors.slice(0, 20);
  }

  /** 用浏览器 CSSOM 再校验一遍（捕获部分拼写/结构问题） */
  function lintWithBrowser(text) {
    var errors = [];
    if (!text || !text.trim()) return errors;
    try {
      var sheet = new win.CSSStyleSheet();
      sheet.replaceSync(text);
      return errors;
    } catch (err) {
      var msg = String(err && err.message ? err.message : err);
      if (msg.indexOf('IndexSizeError') >= 0 && !lintCssText(text).length) return errors; // 内容过长/环境限制，与语法无关
      var lineMatch = msg.match(/[Ll]ine (\d+)/);
      var line = lineMatch ? Number(lineMatch[1]) : 0;
      if (!line) {
        // 浏览器不总是给出行号，用简易检查定位（括号/注释/字符串）
        var basic = lintCssText(text);
        if (basic.length) return basic;
        line = 1;
      }
      errors.push({ line: line || 1, message: 'CSS 解析失败：' + msg });
      return errors;
    }
  }

  function lintCss(manual) {
    var text = els.codeInput ? els.codeInput.value : '';
    var errors = [];
    // 统一使用浏览器 CSSOM 校验（无法解析时回退到简易检查）
    if (win.CSSStyleSheet && typeof win.CSSStyleSheet === 'function' && win.CSSStyleSheet.prototype && win.CSSStyleSheet.prototype.replaceSync) {
      errors = lintWithBrowser(text);
    } else {
      errors = lintCssText(text);
    }
    showLint(errors, manual);
    return errors;
  }

  function showLint(errors, manual) {
    var badge = els.root.querySelector('[data-role="css-status"]');
    var foot = els.root.querySelector('[data-role="css-msg"]');
    if (!badge || !foot) return;
    badge.classList.remove('is-error', 'is-ok');
    if (!errors.length) {
      badge.textContent = '语法正常';
      badge.classList.add('is-ok');
      foot.classList.remove('is-error');
      foot.textContent = '用户 CSS 已生效（最后注入，优先级最高）。';
      if (manual) notify('CSS 语法正常', 'ok');
      return;
    }
    badge.textContent = errors.length + ' 处问题';
    badge.classList.add('is-error');
    foot.classList.add('is-error');
    foot.textContent = '';
    errors.slice(0, 5).forEach(function (err) {
      var lineEl = doc.createElement('div');
      lineEl.className = 'err-line';
      lineEl.setAttribute('role', 'button');
      lineEl.tabIndex = 0;
      var b = doc.createElement('b');
      b.textContent = '第 ' + err.line + ' 行';
      lineEl.appendChild(b);
      lineEl.appendChild(doc.createTextNode(err.message));
      var jump = function () {
        var input = els.codeInput;
        if (!input) return;
        var lines = input.value.split('\n');
        var pos = 0;
        for (var i = 0; i < Math.max(0, err.line - 1) && i < lines.length; i++) pos += lines[i].length + 1;
        input.focus();
        input.setSelectionRange(pos, pos + (lines[err.line - 1] || '').length);
        if (els.userCssScroll) els.userCssScroll.scrollTop = Math.max(0, (err.line - 3) * 20);
      };
      lineEl.addEventListener('click', jump);
      lineEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') jump(); });
      foot.appendChild(lineEl);
    });
    if (errors.length > 1) foot.appendChild(doc.createTextNode('（只显示前 5 处）'));
    var tip = doc.createElement('div');
    tip.textContent = '页面仍正常运行，可继续修改。';
    foot.appendChild(tip);
    if (manual) notify('CSS 有 ' + errors.length + ' 处问题，已定位到编辑器', 'warn');
  }

  /** 外部（如区块「去写样式」）插入内容 */
  function insertUserCss(text) {
    if (!els.codeInput) return;
    var input = els.codeInput;
    var pos = input.selectionStart == null ? input.value.length : input.selectionStart;
    input.value = input.value.slice(0, pos) + text + input.value.slice(input.selectionEnd || pos);
    refreshCodeHighlights();
    applyCss();
    input.focus();
    var caret = pos + text.length - 3;
    try { input.setSelectionRange(caret, caret); } catch (e) { /* 忽略 */ }
  }

  return {
    mount: mount,
    sync: sync,
    insertUserCss: insertUserCss,
    lint: function () { return lintCss(true); },
    applyCss: applyCss,
    /** 单元测试/调试用 */
    lintCssText: lintCssText,
    highlight: highlightCss
  };
});
