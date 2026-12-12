/*!
 * 自介条生成器 · js/export.js
 * 导出与导入：
 *   - PNG 图片（1x / 2x / 3x，可选透明背景）
 *   - PDF（按预览区实际尺寸输出，一页装下，不切版、无白边）
 *   - HTML 单文件版（CSS、图片全部内联）
 *   - HTML 多文件版（ZIP：index.html + css/ + js/ + 图片）
 *   - 数据 ZIP（完整项目文件，含可继续编辑的数据）
 *   - 导入 JSON / 项目 ZIP
 *
 * 实现说明：
 *   - 第三方库只从本地 vendor/ 读取（html2canvas / jsPDF / JSZip），完全离线；
 *   - 导出 HTML / ZIP 时读取本项目的 css/js 源码，保证「与编辑器同一份代码」；
 *   - 读不到的源文件（例如被人为删掉）会使用内置兜底样式，不会让导出失败。
 */
(function (global, factory) {
  var inBrowser = typeof global !== 'undefined' && typeof global.document !== 'undefined';
  var api = factory(inBrowser ? global : null);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.CardExport = api;
})(typeof window !== 'undefined' ? window : this, function (win) {
  'use strict';

  var doc = win ? win.document : null;
  var MAIN = win && win.CardMain;
  var R = win && win.CardRender;
  var D = win && win.CardData;

  /** 导出所需源文件 */
  var SOURCE_FILES = {
    'css/style.css': 'text',
    'js/data.js': 'text',
    'js/render.js': 'text',
    'js/main.js': 'text',
    'vendor/html2canvas.min.js': 'text',
    'vendor/jspdf.umd.min.js': 'text',
    'vendor/jszip.min.js': 'text'
  };
  /** 数据 ZIP 额外包含的源文件（完整项目） */
  var EXTRA_FILES = ['js/editor.js', 'js/settings.js', 'js/export.js', 'README.md', 'LICENSE', 'index.html'];

  var cache = {};
  var imageCounter = 0;

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */
  function notify(msg, type) {
    if (MAIN && MAIN.toast) MAIN.toast(msg, type);
  }

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function nextFrame() {
    return new Promise(function (resolve) {
      if (win.requestAnimationFrame) win.requestAnimationFrame(function () { resolve(); });
      else setTimeout(resolve, 16);
    });
  }

  function pad(n) { return n < 10 ? '0' + n : String(n); }

  function timestamp() {
    var d = new Date();
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
  }

  function safeName(str) {
    var s = String(str || '自介条').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
    return s || '自介条';
  }

  function dataUrlMime(url) {
    var m = /^data:([^;,]+)/i.exec(url || '');
    return m ? m[1].toLowerCase() : '';
  }

  function dataUrlToUint8(url) {
    var m = /^data:[^;,]*;base64,(.*)$/is.exec(url || '');
    if (!m) return null;
    var bin = win.atob(m[1].replace(/\s/g, ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function extForMime(mime) {
    if (!mime) return 'bin';
    if (mime.indexOf('png') >= 0) return 'png';
    if (mime.indexOf('jpeg') >= 0 || mime.indexOf('jpg') >= 0) return 'jpg';
    if (mime.indexOf('webp') >= 0) return 'webp';
    if (mime.indexOf('gif') >= 0) return 'gif';
    if (mime.indexOf('svg') >= 0) return 'svg';
    return 'img';
  }

  function textToUint8(str) {
    if (win.TextEncoder) return new win.TextEncoder().encode(str);
    var out = new Uint8Array(str.length * 3);
    var len = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) out[len++] = c;
      else if (c < 0x800) {
        out[len++] = 0xc0 | (c >> 6);
        out[len++] = 0x80 | (c & 63);
      } else if (c >= 0xd800 && c <= 0xdbff) {
        var c2 = str.charCodeAt(++i);
        var cp = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
        out[len++] = 0xf0 | (cp >> 18);
        out[len++] = 0x80 | ((cp >> 12) & 63);
        out[len++] = 0x80 | ((cp >> 6) & 63);
        out[len++] = 0x80 | (cp & 63);
      } else {
        out[len++] = 0xe0 | (c >> 12);
        out[len++] = 0x80 | ((c >> 6) & 63);
        out[len++] = 0x80 | (c & 63);
      }
    }
    return out.subarray(0, len);
  }

  function decodeBytes(u8) {
    if (win.TextDecoder) return new win.TextDecoder('utf-8').decode(u8);
    var s = '';
    for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }

  /* ------------------------------------------------------------------ *
   * 加载本地 vendor 库
   * ------------------------------------------------------------------ */
  function loadScript(path) {
    if (cache[path]) return cache[path];
    cache[path] = new Promise(function (resolve, reject) {
      var s = doc.createElement('script');
      s.src = path;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () {
        delete cache[path];
        reject(new Error('无法加载本地库 ' + path + '（请确认 vendor 目录完整）'));
      };
      doc.head.appendChild(s);
    });
    return cache[path];
  }

  function ensureHtml2canvas() {
    if (win.html2canvas) return Promise.resolve(win.html2canvas);
    return loadScript('vendor/html2canvas.min.js').then(function () {
      if (!win.html2canvas) throw new Error('html2canvas 加载失败');
      return win.html2canvas;
    });
  }

  function ensureJsPDF() {
    if (win.jspdf && win.jspdf.jsPDF) return Promise.resolve(win.jspdf.jsPDF);
    return loadScript('vendor/jspdf.umd.min.js').then(function () {
      if (!win.jspdf || !win.jspdf.jsPDF) throw new Error('jsPDF 加载失败');
      return win.jspdf.jsPDF;
    });
  }

  function ensureJSZip() {
    if (win.JSZip) return Promise.resolve(win.JSZip);
    return loadScript('vendor/jszip.min.js').then(function () {
      if (!win.JSZip) throw new Error('JSZip 加载失败');
      return win.JSZip;
    });
  }

  /** 用 XHR 读取本地源文件（file:// 下 fetch 受限，XHR 更兼容） */
  function xhrText(path) {
    return new Promise(function (resolve, reject) {
      try {
        var xhr = new win.XMLHttpRequest();
        xhr.open('GET', path, true);
        xhr.responseType = 'text';
        xhr.onload = function () {
          // file:// 下部分浏览器 status 为 0 但内容正常
          if (xhr.status >= 200 && xhr.status < 300 || (xhr.status === 0 && xhr.responseText != null)) {
            resolve(xhr.responseText);
          } else {
            reject(new Error('HTTP ' + xhr.status));
          }
        };
        xhr.onerror = function () { reject(new Error('网络错误')); };
        xhr.send();
      } catch (err) {
        reject(err);
      }
    });
  }

  /** 读取导出用的源文件（带缓存）：优先 fetch，失败回退 XHR */
  var warned = {};
  function fetchSource(path) {
    if (cache['file:' + path]) return cache['file:' + path];
    var p = Promise.resolve().then(function () {
      if (typeof win.fetch !== 'function') throw new Error('no fetch');
      return win.fetch(path).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      });
    }).catch(function () {
      return xhrText(path);
    }).catch(function (err) {
      if (!warned[path]) {
        warned[path] = true;
        if (win.console) win.console.warn('[导出] 读取 ' + path + ' 失败（将使用内置兜底）：', err && err.message);
      }
      return '';
    });
    cache['file:' + path] = p;
    return p;
  }

  /** 读取不到时使用的内置兜底（保证导出永不因缺文件而失败） */
  var FALLBACKS = {
    'css/style.css': '/* 内置兜底样式 */\n.card-root{--card-width:460px;--card-font-size:15px;--card-text:#3b2f4a;--card-radius:16px;--card-padding:22px;'
      + 'width:var(--card-width);box-sizing:border-box;padding:var(--card-padding);border-radius:var(--card-radius);color:var(--card-text);'
      + 'font-family:"PingFang SC","HarmonyOS Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;font-size:var(--card-font-size);line-height:1.7;'
      + 'background:#fdf6fb;overflow-wrap:break-word}\n.card-inner{display:flex;flex-direction:column;gap:14px}\n.card-title{margin:0;font-weight:800;text-align:center}'
      + '\n.card-block{background:rgba(255,255,255,.78);border-radius:10px;padding:10px 12px}\n.card-block.is-empty{display:none}'
      + '\n.card-tags{display:flex;flex-wrap:wrap;gap:8px}\n.card-tag{padding:4px 10px;border-radius:8px;background:#efe9ff;color:#5b3fa8}'
      + '\n.card-items{display:flex;flex-direction:column;gap:8px}\n.card-item{display:flex;gap:8px}\n.card-item__key{font-weight:700}'
      + '\n.card-text{white-space:pre-wrap}\n.card-image{display:block;width:100%;height:auto}'
      + '\n.card-media-row{display:flex;gap:12px;align-items:flex-start}\n.card-media-row__thumb{flex:0 0 96px}\n.card-media-row__body{flex:1 1 auto;min-width:0}',
    'js/render.js': '(function(){var D=window.CardData;function esc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}'
      + 'function el(t,c,h){var e=document.createElement(t);if(c)e.className=c;if(h!=null)e.innerHTML=h;return e;}'
      + 'function tags(b){var w=el("div","card-tags");(b.tags||[]).forEach(function(t){var s=el("span","card-tag",esc(t.text));if(t.color)s.style.color=t.color;if(t.bg)s.style.background=t.bg;w.appendChild(s);});return w;}'
      + 'function items(b){var w=el("div","card-items");(b.items||[]).forEach(function(it){var r=el("div","card-item"+(it.key?"":" card-item--full"));if(it.key)r.appendChild(el("span","card-item__key",esc(it.key)));r.appendChild(el("span","card-item__value",esc(it.value)));w.appendChild(r);});return w;}'
      + 'function img(b){if(b.image){var i=document.createElement("img");i.className="card-image";i.src=b.image;i.alt="";return i;}return el("div","card-image is-empty");}'
      + 'function renderCard(data){var root=el("div","card-root");var s=data.settings||{};root.style.width=(Number(s.width)||460)+"px";if(s.textColor)root.style.color=s.textColor;'
      + 'if(s.fontSize)root.style.fontSize=s.fontSize+"px";if(s.radius!=null)root.style.borderRadius=s.radius+"px";if(s.padding!=null)root.style.padding=s.padding+"px";'
      + 'if(s.bgType==="solid")root.style.background=s.bgColor||"";else if(s.bgType==="gradient")root.style.background="linear-gradient("+(s.bgAngle||150)+"deg,"+(s.bgColor||"#fdf6fb")+","+(s.bgColor2||"#eef2ff")+")";'
      + 'var inner=el("div","card-inner");var h=el("h1","card-title",esc(data.title||""));if(s.titleVisible===false)h.hidden=true;inner.appendChild(h);var list=el("div","card-stack");'
      + '(data.blocks||[]).forEach(function(b){if(b.hidden)return;var n=el("div","card-block");if(b.kind==="tags")n.appendChild(tags(b));else if(b.kind==="list")n.appendChild(items(b));'
      + 'else if(b.kind==="text")n.appendChild(el("div","card-text",esc(b.text)));else if(b.kind==="image")n.appendChild(img(b));'
      + 'else if(b.kind==="imageTags"||b.kind==="imageList"){var r=el("div","card-media-row"),t=el("div","card-media-row__thumb");t.appendChild(img(b));var c=el("div","card-media-row__body");c.appendChild(b.kind==="imageTags"?tags(b):items(b));r.appendChild(t);r.appendChild(c);n.appendChild(r);}'
      + 'if(b.style){if(b.style.color)n.style.color=b.style.color;if(b.style.background)n.style.background=b.style.background;}list.appendChild(n);});inner.appendChild(list);root.appendChild(inner);'
      + 'var u=document.createElement("style");u.textContent="\n"+((s.userCss)||"")+"\n";root.appendChild(u);return root;}'
      + 'window.CardRender={renderCard:renderCard,renderInto:function(){},waitForImages:function(){return Promise.resolve();},applyUserCss:function(){}};})();',
    'js/data.js': 'window.CardData={VERSION:1,STORAGE_KEY:"profileCardGenerator.v1",LABEL_MAX_LENGTH:25,BLOCK_TYPES:{},PRESETS:[],'
      + 'FONT_OPTIONS:[{id:"sans",name:"系统黑体",css:"sans-serif"}],DEFAULT_SETTINGS:{title:"自介条",width:460},'
      + 'uid:function(p){return (p||"id")+"-"+Math.random().toString(36).slice(2,8);},clone:function(v){return v==null?v:JSON.parse(JSON.stringify(v));},'
      + 'withDefaults:function(u,d){return Object.assign({},d,u);},normalizeColor:function(v){return v||"";},hasTags:function(){return false;},hasEntries:function(){return false;},'
      + 'newBlock:function(k){return {id:this.uid("blk"),kind:k,hidden:false,style:{}};},defaultBlockStyle:function(){return {};},fontCss:function(){return "sans-serif";},'
      + 'createDefaultData:function(){return {version:1,title:"自介条",settings:{title:"自介条",width:460},blocks:[],meta:{}};},'
      + 'normalizeData:function(raw){return {data:raw,warnings:[]};},summarize:function(){return {};}};'
  };

  function sourceText(path, text) {
    if (text) return text;
    return FALLBACKS[path] || '';
  }

  /* ------------------------------------------------------------------ *
   * 导出前的准备：锁定预览尺寸、等待字体与图片
   * ------------------------------------------------------------------ */
  /** 当前所在分区（导出前若预览被隐藏，需要先切回来再测量尺寸） */
  function currentTab() {
    var names = ['editor', 'preview', 'settings', 'operation', 'data'];
    for (var i = 0; i < names.length; i++) {
      var panel = doc.querySelector('[data-panel="' + names[i] + '"]');
      if (panel && !panel.hidden) return names[i];
    }
    return 'editor';
  }

  var restoreTab = null;

  /**
   * 导出前的准备：确保卡片可测量（必要时切到编辑器分区）、锁定 1:1 比例。
   * 返回 Promise<{stage, card}>。
   */
  function prepareCard() {
    var stage = MAIN.getStage();
    if (!stage) return Promise.reject(new Error('找不到预览区，请刷新页面后重试'));
    var check = function () {
      var card = stage.querySelector('.card-root');
      if (!card) throw new Error('预览卡片还没有生成');
      var hasBlock = card.querySelector('.card-block');
      var titleText = (card.querySelector('.card-title') || {}).textContent || '';
      if (!hasBlock && !String(titleText).trim()) {
        throw new Error('预览里还没有内容：先在编辑器添加预制区或区块，再导出');
      }
      return card;
    };
    return Promise.resolve().then(function () {
      var card = check();
      var size = cardSize(card);
      if (size.width > 0 && size.height > 0) return { stage: stage, card: card };
      // 预览所在分区被隐藏时尺寸为 0：切到编辑器，等一帧再测量
      var prev = currentTab();
      if (prev !== 'editor') {
        restoreTab = prev;
        MAIN.switchTab('editor');
      }
      return nextFrame().then(function () { return nextFrame(); }).then(function () {
        return { stage: stage, card: check() };
      });
    }).then(function (prepared) {
      MAIN.setStageScale(1);
      if (MAIN.setExporting) MAIN.setExporting(true);
      return prepared;
    });
  }

  function finishExport() {
    if (MAIN.setExporting) MAIN.setExporting(false);
    if (MAIN.fitStage) MAIN.fitStage();
    // 恢复到导出前的分区（导出时可能临时切到了编辑器）
    var back = restoreTab;
    restoreTab = null;
    if (back && back !== currentTab()) {
      setTimeout(function () { MAIN.switchTab(back); }, 30);
    }
  }

  /** 画布转 PNG Blob：toBlob 失败时回退 toDataURL（部分浏览器超大画布会抛错） */
  function canvasToBlob(canvas) {
    return new Promise(function (resolve, reject) {
      if (typeof canvas.toBlob === 'function') {
        try {
          canvas.toBlob(function (blob) {
            if (blob) resolve(blob);
            else reject(new Error('图片生成失败：画布可能超出浏览器上限，可降低导出倍数或减少图片'));
          }, 'image/png');
          return;
        } catch (err) { /* 回退到 toDataURL */ }
      }
      try {
        var dataUrl = canvas.toDataURL('image/png');
        var bytes = dataUrlToUint8(dataUrl);
        if (!bytes) throw new Error('无法读取画布数据');
        resolve(new win.Blob([bytes], { type: 'image/png' }));
      } catch (err) {
        reject(new Error('图片生成失败：' + ((err && err.message) || err)));
      }
    });
  }

  /** 卡片底色兜底（渐变解析失败时使用） */
  function fallbackBgColor() {
    try {
      var settings = MAIN.getData().settings || {};
      return settings.bgColor || '#fdf6fb';
    } catch (e) {
      return '#fdf6fb';
    }
  }

  function isTransparentColor(value) {
    return !value || value === 'transparent' || /rgba?\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)/i.test(value);
  }

  /**
   * 截图前的兼容处理（html2canvas 对部分 CSS 支持有限）：
   *  - background-clip:text 的渐变文字 → 纯色文字（否则可能整块变色或报 addColorStop 非有限值）
   *  - simple 模式：把渐变背景换成纯色、去掉阴影 / 滤镜 / 遮罩，作为首次失败后的降级重试
   * 返回恢复函数，调用后还原内联样式。
   */
  function applyCaptureFixes(card, simple) {
    var undo = [];
    function override(el, prop, value) {
      undo.push({
        el: el,
        prop: prop,
        value: el.style.getPropertyValue(prop),
        priority: el.style.getPropertyPriority(prop)
      });
      el.style.setProperty(prop, value, 'important');
    }
    var all = [card].concat(Array.prototype.slice.call(card.querySelectorAll('*')));
    all.forEach(function (el) {
      if (!el || el.nodeType !== 1 || !el.style) return;
      var cs;
      try { cs = win.getComputedStyle(el); } catch (e) { return; }
      if (!cs) return;

      // 1) 渐变文字：降级为纯色，保证能截出来
      //    兼容处理：标题元素即使读不到 background-clip（不同浏览器实现不同），只要它带渐变背景也降级
      var clip = cs.webkitBackgroundClip || cs.backgroundClip || '';
      var isTitle = el.className && String(el.className).indexOf('card-title') >= 0;
      var bgImageOf = cs.backgroundImage || el.style.backgroundImage || '';
      var looksLikeGradientText = isTitle && bgImageOf && bgImageOf !== 'none' && /gradient/i.test(bgImageOf);
      if (String(clip).indexOf('text') >= 0 || looksLikeGradientText) {
        // 优先用渐变里的第一个颜色，尽量保持原来的视觉效果
        var gradientColor = (/(rgba?\([^)]+\)|#[0-9a-f]{3,8})/i.exec(bgImageOf) || [])[0];
        var fill = gradientColor || '#6b4fc4';
        if (isTransparentColor(fill)) fill = cs.color && !isTransparentColor(cs.color) ? cs.color : '#6b4fc4';
        // 只改长属性，避免用 background 简写覆盖后无法精确恢复
        override(el, 'background-image', 'none');
        override(el, 'background-clip', 'border-box');
        override(el, '-webkit-background-clip', 'border-box');
        override(el, 'color', fill);
        override(el, '-webkit-text-fill-color', fill);
      }

      if (!simple) return;

      // 2) 降级模式：渐变 → 纯色
      if (el === card) {
        // 卡片背景是通过 --card-bg 变量设置的（可能是渐变或图片）
        var bgVar = el.style.getPropertyValue('--card-bg') || '';
        if (/gradient/i.test(bgVar)) override(el, '--card-bg', fallbackBgColor());
      }
      var bgImage = cs.backgroundImage || '';
      if (bgImage && bgImage !== 'none' && el !== card) {
        var solid = cs.backgroundColor;
        if (isTransparentColor(solid)) solid = 'transparent';
        override(el, 'background-image', 'none');
        if (!isTransparentColor(solid)) override(el, 'background-color', solid);
      }
      // 3) 去掉可能干扰截图的视觉效果
      if (cs.boxShadow && cs.boxShadow !== 'none') override(el, 'box-shadow', 'none');
      if (cs.filter && cs.filter !== 'none') override(el, 'filter', 'none');
      if (cs.backdropFilter && cs.backdropFilter !== 'none') override(el, 'backdrop-filter', 'none');
      if (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') override(el, '-webkit-mask-image', 'none');
      if (cs.mixBlendMode && cs.mixBlendMode !== 'normal') override(el, 'mix-blend-mode', 'normal');
    });
    return function restore() {
      for (var i = undo.length - 1; i >= 0; i--) {
        var r = undo[i];
        try {
          if (r.value === '' || r.value == null) r.el.style.removeProperty(r.prop);
          else r.el.style.setProperty(r.prop, r.value, r.priority || '');
        } catch (e) { /* 忽略单个节点恢复失败 */ }
      }
    };
  }

  /**
   * 卡片尺寸（布局尺寸，不含页面上的预览缩放）。
   * 用 offsetWidth/offsetHeight：它们不受 transform:scale 影响，是卡片真实排版尺寸；
   * 面板被隐藏（display:none）时这些值会是 0，由 prepareCard 负责先切回可见分区。
   */
  function cardSize(card) {
    var rect = card.getBoundingClientRect();
    var logicalWidth = 460;
    try { logicalWidth = Number(MAIN.getData().settings.width) || 460; } catch (e) { /* 忽略 */ }
    var width = card.offsetWidth || card.scrollWidth || rect.width || logicalWidth;
    var height = card.offsetHeight || card.scrollHeight || rect.height || 0;
    return { width: Math.ceil(width), height: Math.ceil(height) };
  }

  /** 从页面已加载的样式表里收集 CSS（file:// 下比 fetch 更可靠） */
  function collectPageCss() {
    var out = [];
    try {
      Array.prototype.forEach.call(doc.styleSheets || [], function (sheet) {
        var rules = null;
        try { rules = sheet.cssRules || sheet.rules; } catch (e) { rules = null; }
        if (!rules) return;
        Array.prototype.forEach.call(rules, function (rule) {
          try { out.push(rule.cssText); } catch (e) { /* 忽略单条规则 */ }
        });
      });
    } catch (e) { /* 忽略 */ }
    return out.join('\n');
  }

  /**
   * 方式一（首选）：SVG <foreignObject> 原生渲染。
   * 由浏览器自己排版和绘制，渐变、渐变文字、flex 等都能正确呈现；
   * 不依赖 html2canvas，因此不会出现 addColorStop 之类的解析错误。
   */
  function captureNative(card, opts) {
    opts = opts || {};
    var scale = opts.scale || 2;
    var size = cardSize(card);
    if (!size.width || !size.height) {
      return Promise.reject(new Error('卡片尺寸异常（宽或高为 0），请切到编辑器后重试'));
    }
    return Promise.resolve(fetchSource('css/style.css')).then(function (css) {
      var styleText = sourceText('css/style.css', css);
      // 源文件读不到（file:// 受限）时，用页面里已加载的样式表兜住
      if (!styleText || styleText.indexOf('.card-root') < 0) {
        var pageCss = collectPageCss();
        if (pageCss && pageCss.indexOf('.card-root') >= 0) styleText = pageCss;
      }
      var markup = buildSvgMarkup(card, size.width, size.height, styleText);
      return loadSvgImage(markup).then(function (img) {
        var canvas = doc.createElement('canvas');
        canvas.width = Math.max(1, Math.round(size.width * scale));
        canvas.height = Math.max(1, Math.round(size.height * scale));
        var ctx = canvas.getContext && canvas.getContext('2d');
        if (!ctx) throw new Error('当前浏览器不支持画布');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (typeof ctx.setTransform === 'function') ctx.setTransform(scale, 0, 0, scale, 0, 0);
        else ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, size.width, size.height);
        return { canvas: canvas, width: size.width, height: size.height, native: true };
      });
    });
  }

  /** 用卡片的克隆节点 + 内联样式拼出 SVG（CSS 以 CDATA 内嵌，避免 XML 转义问题） */
  function buildSvgMarkup(card, width, height, css) {
    var clone = card.cloneNode(true);
    // 去掉预览里临时的高亮标记
    Array.prototype.forEach.call(clone.querySelectorAll('.is-located'), function (n) {
      n.classList.remove('is-located');
    });
    clone.style.margin = '0';
    var xhtml;
    try {
      xhtml = new win.XMLSerializer().serializeToString(clone);
    } catch (err) {
      throw new Error('无法序列化卡片结构：' + ((err && err.message) || err));
    }
    var safeCss = String(css || '').replace(/\]\]>/g, ']] >');
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
      '" viewBox="0 0 ' + width + ' ' + height + '">' +
      '<foreignObject x="0" y="0" width="100%" height="100%">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" style="margin:0;padding:0;width:' + width + 'px;height:' + height +
      'px;overflow:hidden;">' +
      '<style type="text/css"><![CDATA[' + safeCss + ']]></style>' +
      xhtml +
      '</div></foreignObject></svg>';
  }

  /** 把 SVG 文本加载成 Image（带超时，避免个别浏览器不回调） */
  function loadSvgImage(markup) {
    return new Promise(function (resolve, reject) {
      var img = new win.Image();
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        reject(new Error('原生渲染超时'));
      }, 8000);
      img.onload = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(new Error('浏览器拒绝渲染该 SVG（可能不支持图片或字体）'));
      };
      try {
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
      } catch (err) {
        clearTimeout(timer);
        done = true;
        reject(new Error('SVG 数据过大：' + ((err && err.message) || err)));
      }
    });
  }

  /**
   * 方式二（回退）：html2canvas 截图。
   * 截图前做兼容处理，失败时用「纯色化 + 去阴影」再试一次。
   */
  function captureHtml2canvas(card, opts) {
    opts = opts || {};
    var scale = opts.scale || 2;
    var simple = !!opts.simple;
    var size = cardSize(card);
    if (!size.width || !size.height) {
      return Promise.reject(new Error('卡片尺寸异常（宽或高为 0），请切到编辑器后重试'));
    }
    var width = size.width;
    var height = size.height;
    var undoList = [];
    var restoreBg = null;
    var restoreShadow = null;
    if (opts.transparent) {
      restoreBg = card.style.getPropertyValue('--card-bg');
      restoreShadow = card.style.boxShadow;
      card.style.setProperty('--card-bg', 'transparent');
      card.style.boxShadow = 'none';
    }
    try {
      undoList.push(applyCaptureFixes(card, simple));
    } catch (err) {
      if (win.console) win.console.warn('[导出] 截图前的样式兼容处理失败：', err && err.message);
    }
    function cleanup() {
      while (undoList.length) {
        try { undoList.pop()(); } catch (e) { /* 忽略 */ }
      }
      if (restoreBg != null) card.style.setProperty('--card-bg', restoreBg);
      if (restoreShadow != null) card.style.boxShadow = restoreShadow;
    }
    return ensureHtml2canvas().then(function (html2canvas) {
      return R.waitForImages(card, 5000).then(function () {
        return html2canvas(card, {
          scale: scale,
          useCORS: true,
          allowTaint: false,
          backgroundColor: opts.transparent ? null : undefined,
          logging: false,
          width: width,
          height: height
        });
      });
    }).then(function (canvas) {
      cleanup();
      return { canvas: canvas, width: width, height: height, simple: simple };
    }).catch(function (err) {
      cleanup();
      if (!simple) {
        if (win.console) win.console.warn('[导出] 首次截图失败，改用兼容模式重试：', err && (err.message || err));
        return captureHtml2canvas(card, { scale: scale, transparent: opts.transparent, simple: true });
      }
      throw new Error('截图失败：' + ((err && err.message) || err) +
        '。可尝试：关闭高级 CSS 里复杂的渐变/滤镜，或减少图片后再导出');
    });
  }

  /**
   * 统一截图入口：
   *   1) 优先 SVG 原生渲染（由浏览器绘制，渐变文字也能正确导出）
   *   2) 原生失败时自动回退 html2canvas（带兼容模式重试）
   */
  function capture(card, opts) {
    opts = opts || {};
    return captureNative(card, opts).catch(function (err) {
      if (win.console) win.console.info('[导出] 原生渲染不可用，改用 html2canvas：', err && err.message);
      return captureHtml2canvas(card, opts);
    });
  }

  /* ------------------------------------------------------------------ *
   * 导出：PNG
   * ------------------------------------------------------------------ */
  function exportPng(opts) {
    opts = opts || {};
    var scale = Number(opts.scale) || 2;
    var transparent = !!opts.transparent;
    return MAIN.withBusy('正在生成图片（' + scale + 'x）…', function () {
      return prepareCard().then(function (prepared) {
        return nextFrame().then(function () {
          return capture(prepared.card, { scale: scale, transparent: transparent });
        });
      }).then(function (res) {
        return canvasToBlob(res.canvas).then(function (blob) {
          var name = safeName(MAIN.getData().title) + '_' + timestamp() + (transparent ? '_透明' : '') + '_' + scale + 'x.png';
          MAIN.downloadBlob(blob, name);
          notify('图片已导出（' + res.canvas.width + '×' + res.canvas.height + '）' + (res.native ? ' · 原生渲染' : (res.simple ? ' · 已用兼容模式' : '')), 'ok');
        });
      }).then(function () { finishExport(); }, function (err) {
        finishExport();
        throw err;
      });
    });
  }

  /* ------------------------------------------------------------------ *
   * 导出：PDF（按预览实际尺寸一页输出）
   * ------------------------------------------------------------------ */
  function exportPdf() {
    return MAIN.withBusy('正在生成 PDF…', function () {
      var jsPDF = null;
      return prepareCard()
        .then(function (prepared) {
          return nextFrame().then(function () { return prepared; });
        })
        .then(function (prepared) { return ensureJsPDF().then(function (Lib) { jsPDF = Lib; return prepared; }); })
        .then(function (prepared) {
          return capture(prepared.card, { scale: Math.min(3, Math.max(2, Math.ceil(win.devicePixelRatio || 1) + 1)) });
        })
        .then(function (res) {
          var canvas = res.canvas;
          // 页尺寸 = 卡片真实像素尺寸（px 单位），一页装下，不切版、无白边
          var pdf = new jsPDF({
            orientation: canvas.width >= canvas.height ? 'landscape' : 'portrait',
            unit: 'px',
            format: [canvas.width, canvas.height],
            compress: true,
            putOnlyUsedFonts: true
          });
          // 用 JPEG 保证 PDF 体积可控；透明区域先垫白底
          var jpeg;
          try {
            var flat = doc.createElement('canvas');
            flat.width = canvas.width;
            flat.height = canvas.height;
            var ctx = flat.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, flat.width, flat.height);
            ctx.drawImage(canvas, 0, 0);
            jpeg = flat.toDataURL('image/jpeg', 0.95);
          } catch (err) {
            throw new Error('生成 PDF 图片失败：' + ((err && err.message) || err));
          }
          pdf.addImage(jpeg, 'JPEG', 0, 0, canvas.width, canvas.height, undefined, 'SLOW');
          var blob = pdf.output('blob');
          MAIN.downloadBlob(blob, safeName(MAIN.getData().title) + '_' + timestamp() + '.pdf');
          notify('PDF 已导出（' + res.width + '×' + res.height + ' px）' + (res.native ? ' · 原生渲染' : (res.simple ? ' · 已用兼容模式' : '')), 'ok');
        })
        .then(function () { finishExport(); }, function (err) {
          finishExport();
          throw err;
        });
    });
  }

  /* ------------------------------------------------------------------ *
   * 导出：HTML（单文件 / 多文件）
   * ------------------------------------------------------------------ */

  /** 提取 / 重写 data URL 图片 */
  function collectImages(data) {
    imageCounter = 0;
    var images = [];
    var seen = {};
    function walk(obj) {
      if (!obj || typeof obj !== 'object') return;
      Object.keys(obj).forEach(function (k) {
        var v = obj[k];
        if (typeof v === 'string' && /^data:image\//i.test(v) && !seen[v]) {
          seen[v] = true;
          var mime = dataUrlMime(v);
          var ext = extForMime(mime);
          var name = 'images/' + (++imageCounter) + '.' + ext;
          images.push({ key: k, name: name, dataUrl: v, mime: mime });
        } else if (v && typeof v === 'object') {
          walk(v);
        }
      });
    }
    walk(data);
    return images;
  }

  function replaceDataUrls(obj, map) {
    if (!obj || typeof obj !== 'object') return obj;
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (typeof v === 'string' && map[v]) obj[k] = map[v];
      else if (v && typeof v === 'object') replaceDataUrls(v, map);
    });
    return obj;
  }

  /**
   * 独立 HTML 版的挂载脚本：只调用 CardRender 渲染数据，不含编辑器 / 导出逻辑。
   * 渲染库（render.js 全文）以独立 <script> 直接内联，避免 innerHTML 注入的脚本不执行。
   */
  var STANDALONE_LOADER = [
    '/* 独立 HTML 版：只渲染、不编辑 */',
    '(function () {',
    '  var stage = document.getElementById("stage");',
    '  var empty = document.getElementById("empty");',
    '  var data;',
    '  try {',
    '    data = JSON.parse(document.getElementById("card-data").textContent);',
    '  } catch (e) {',
    '    empty.hidden = false;',
    '    empty.textContent = "数据解析失败：" + e.message;',
    '    return;',
    '  }',
    '  try {',
    '    if (!window.CardData && window.__CARD_DATA_DEFAULTS__) window.CardData = window.__CARD_DATA_DEFAULTS__;',
    '    var root = window.CardRender.renderCard(data);',
    '    stage.appendChild(root);',
    '    document.title = data.title || "自介条";',
    '  } catch (e) {',
    '    empty.hidden = false;',
    '    empty.textContent = "渲染失败：" + e.message;',
    '    if (window.console) window.console.error(e);',
    '  }',
    '})();'
  ].join('\n');

  /** 内联脚本时防止源码里的 </script 提前闭合标签 */
  function inlineScriptSafe(code) {
    return String(code || '').replace(/<\/script/gi, '<\\/script');
  }

  var STANDALONE_HTML = [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<title>__TITLE__</title>',
    '<!-- 由「自介条生成器」导出的单文件 HTML：CSS、图片已内联，可离线独立打开 -->',
    '<style id="app-css">',
    '__CSS__',
    '</style>',
    '<style id="standalone-css">',
    'html,body{margin:0;padding:0;min-height:100%;}',
    'body{background:#f2f0f6;display:flex;justify-content:center;align-items:flex-start;padding:24px 12px 40px;}',
    '#stage{max-width:100%;}',
    '#stage .card-root{margin:0 auto;box-shadow:0 14px 38px -20px rgba(70,40,110,.45);}',
    '#empty{padding:40px;font-family:sans-serif;color:#665;}',
    '@media (max-width:520px){body{padding:12px 6px 24px;}}',
    '@media print{body{background:#fff;padding:0;}#stage .card-root{box-shadow:none;}}',
    '</style>',
    '</head>',
    '<body>',
    '<main id="stage"></main>',
    '<div id="empty" hidden></div>',
    '<script type="application/json" id="card-data">__DATA__</script>',
    '<!-- 渲染库：与编辑器同一份 js/data.js + js/render.js，内联后无需任何外部文件 -->',
    '<script id="card-data-js">__DATA_JS__</script>',
    '<script id="card-render-js">__RENDER_JS__</script>',
    '<script id="card-loader">__LOADER__</script>',
    '</body>',
    '</html>'
  ].join('\n');

  function jsonForHtml(obj) {
    // 防止数据里的 </script> 提前闭合脚本标签；同时保证 JSON 里没有裸的 U+2028/2029
    return JSON.stringify(obj, null, 2)
      .replace(/<\//g, '<\\/')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  function buildStandaloneHtml(data, css, renderSrc, dataSrc) {
    return STANDALONE_HTML
      .replace('__TITLE__', R.esc(data.title || '自介条'))
      .replace('__CSS__', inlineScriptSafe(css))
      .replace('__DATA__', jsonForHtml(data))
      .replace('__DATA_JS__', inlineScriptSafe(dataSrc))
      .replace('__RENDER_JS__', inlineScriptSafe(renderSrc))
      .replace('__LOADER__', STANDALONE_LOADER);
  }

  function exportHtmlSingle() {
    return MAIN.withBusy('正在打包单文件 HTML…', function () {
      var data = D.clone(MAIN.getData());
      return Promise.all([fetchSource('css/style.css'), fetchSource('js/render.js'), fetchSource('js/data.js')]).then(function (res) {
        var css = sourceText('css/style.css', res[0]);
        var renderSrc = sourceText('js/render.js', res[1]);
        var dataSrc = sourceText('js/data.js', res[2]);
        var html = buildStandaloneHtml(data, css, renderSrc, dataSrc);
        var blob = new win.Blob([html], { type: 'text/html;charset=utf-8' });
        MAIN.downloadBlob(blob, safeName(data.title) + '_单文件_' + timestamp() + '.html');
        notify('单文件 HTML 已导出（可直接双击打开）', 'ok');
      });
    });
  }

  /** 多文件版：index.html + css/ + js/ + images/ + data.json */
  function exportHtmlFolder() {
    return MAIN.withBusy('正在打包多文件 ZIP…', function () {
      var data = D.clone(MAIN.getData());
      var images = collectImages(data);
      var map = {};
      images.forEach(function (img) {
        map[img.dataUrl] = img.name;
        img.file = img.name;
      });
      replaceDataUrls(data, map);

      // 多文件版：源码分开存放，但用独立的 js/app.js 负责「只渲染」，
      // 不能再引用 js/main.js（那是编辑器入口，需要整套界面 DOM，会直接报错导致空白）。
      var files = ['css/style.css', 'js/data.js', 'js/render.js'];
      return Promise.all(files.map(fetchSource)).then(function (sources) {
        var srcMap = {};
        files.forEach(function (f, i) { srcMap[f] = sourceText(f, sources[i]); });

        var html = [
          '<!DOCTYPE html>',
          '<html lang="zh-CN">',
          '<head>',
          '<meta charset="UTF-8">',
          '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
          '<title>' + R.esc(data.title || '自介条') + '</title>',
          '<!-- 由「自介条生成器」导出的多文件版：index.html + css/ + js/ + images/ -->',
          '<!-- 双击 index.html 即可离线查看；data.json 是同一份数据，便于二次开发 -->',
          '<link rel="stylesheet" href="css/style.css">',
          '<style>',
          'html,body{margin:0;padding:0;min-height:100%;}',
          'body{background:#f2f0f6;display:flex;justify-content:center;align-items:flex-start;padding:24px 12px 40px;}',
          '#stage{max-width:100%;}',
          '#stage .card-root{margin:0 auto;box-shadow:0 14px 38px -20px rgba(70,40,110,.45);}',
          '#empty{padding:40px;font-family:sans-serif;color:#665;}',
          '@media (max-width:520px){body{padding:12px 6px 24px;}}',
          '@media print{body{background:#fff;padding:0;}#stage .card-root{box-shadow:none;}}',
          '</style>',
          '</head>',
          '<body>',
          '<main id="stage"></main>',
          '<div id="empty" hidden></div>',
          '<script type="application/json" id="card-data">' + jsonForHtml(data) + '<\/script>',
          '<script src="js/data.js"><\/script>',
          '<script src="js/render.js"><\/script>',
          '<script src="js/app.js"><\/script>',
          '</body>',
          '</html>'
        ].join('\n');

        return ensureJSZip().then(function (JSZip) {
          var zip = new JSZip();
          zip.file('index.html', html);
          zip.file('css/style.css', srcMap['css/style.css'] || '');
          zip.file('js/data.js', srcMap['js/data.js'] || '');
          zip.file('js/render.js', srcMap['js/render.js'] || '');
          zip.file('js/app.js', STANDALONE_LOADER);
          zip.file('data.json', JSON.stringify(data, null, 2));
          if (images.length) {
            zip.file('images/README.txt', '本目录存放卡片里用到的图片，index.html 通过相对路径引用。\n共 ' + images.length + ' 张。\n');
          }
          images.forEach(function (img) {
            var bytes = dataUrlToUint8(img.dataUrl);
            if (bytes) zip.file(img.file, bytes);
          });
          return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        });
      }).then(function (blob) {
        MAIN.downloadBlob(blob, safeName(data.title) + '_多文件_' + timestamp() + '.zip');
        notify('多文件 ZIP 已导出（' + images.length + ' 张图片）', 'ok');
      });
    });
  }

  /* ------------------------------------------------------------------ *
   * 导出：数据 ZIP（完整项目 + 可编辑数据）
   * ------------------------------------------------------------------ */
  /** 当前页面序列化（拿不到源文件时的兜底，保证项目 ZIP 里一定有可打开的 index.html） */
  function serializeCurrentPage() {
    if (!doc || !doc.documentElement) return '';
    var clone = doc.documentElement.cloneNode(true);
    // 去掉运行期插入的动态节点，尽量接近源文件
    Array.prototype.forEach.call(clone.querySelectorAll('#busyOverlay, #toastHost, .toast, script[data-runtime]'), function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    return '<!DOCTYPE html>\n' + clone.outerHTML + '\n';
  }

  function exportProjectZip() {
    return MAIN.withBusy('正在打包项目 ZIP…', function () {
      var data = D.clone(MAIN.getData());
      var paths = Object.keys(SOURCE_FILES).concat(EXTRA_FILES);
      return Promise.all(paths.map(fetchSource)).then(function (sources) {
        return ensureJSZip().then(function (JSZip) {
          var zip = new JSZip();
          paths.forEach(function (p, i) {
            var text = sources[i];
            if (!text && /^vendor\//.test(p)) text = '/* 未随包提供的第三方库（见 vendor/*.LICENSE）。重新导出请在本工具内操作。 */';
            if (!text && p === 'index.html') text = serializeCurrentPage();
            // vendor 里的库本身已压缩，直接存储（STORE）可大幅加快打包速度
            var opts = /^vendor\//.test(p) ? { compression: 'STORE' } : undefined;
            zip.file(p, sourceText(p, text), opts);
          });
          zip.file('project.json', JSON.stringify({
            format: 'profile-card-project',
            version: D.VERSION,
            exportedAt: new Date().toISOString()
          }, null, 2));
          zip.file('data.json', JSON.stringify(data, null, 2));
          return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
        });
      }).then(function (blob) {
        MAIN.downloadBlob(blob, safeName(data.title) + '_项目_' + timestamp() + '.zip');
        notify('项目 ZIP 已导出（含数据，可再次导入继续编辑）', 'ok');
      });
    });
  }

  /* ------------------------------------------------------------------ *
   * 导入：JSON / 项目 ZIP
   * ------------------------------------------------------------------ */
  function importJsonFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new win.FileReader();
      reader.onload = function () {
        try {
          var parsed = JSON.parse(String(reader.result));
          resolve(parsed);
        } catch (err) {
          reject(new Error('JSON 解析失败：' + err.message));
        }
      };
      reader.onerror = function () { reject(new Error('文件读取失败')); };
      reader.readAsText(file, 'utf-8');
    });
  }

  function importZipFile(file) {
    return ensureJSZip().then(function (JSZip) {
      return JSZip.loadAsync(file);
    }).then(function (zip) {
      var entry = zip.file(/^data\.json$/i)[0] || zip.file(/(^|\/)data\.json$/i)[0];
      if (!entry) throw new Error('ZIP 中没有 data.json，可能不是本工具导出的项目');
      return entry.async('string').then(function (txt) { return JSON.parse(txt); });
    }).catch(function (err) {
      if (/data\.json/.test(err.message)) throw err;
      throw new Error('ZIP 读取失败：' + err.message);
    });
  }

  function importFile(file) {
    if (!file) return Promise.resolve();
    var isZip = /\.zip$/i.test(file.name) || /zip/.test(file.type);
    var isJson = /\.json$/i.test(file.name) || /json/.test(file.type);
    return MAIN.withBusy('正在读取文件…', function () {
      var task = isZip ? importZipFile(file) : (isJson ? importJsonFile(file) :
        importJsonFile(file).catch(function () { return importZipFile(file); }));
      return task.then(function (raw) {
        return MAIN.importData(raw, file.name);
      });
    });
  }

  return {
    exportPng: exportPng,
    exportPdf: exportPdf,
    exportHtmlSingle: exportHtmlSingle,
    exportHtmlFolder: exportHtmlFolder,
    exportProjectZip: exportProjectZip,
    importFile: importFile,
    /** 供调试/测试 */
    _lint: { jsonForHtml: jsonForHtml, collectImages: collectImages, applyCaptureFixes: applyCaptureFixes },
    ensureHtml2canvas: ensureHtml2canvas,
    ensureJsPDF: ensureJsPDF,
    ensureJSZip: ensureJSZip
  };
});
