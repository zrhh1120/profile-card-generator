/*!
 * 自介条生成器 · js/render.js
 * 预览渲染：把「数据对象」渲染成一块干净的 DOM（卡片）。
 *
 * 约束：
 *  - 预览区内不放任何编辑按钮，所见即所得；导出图片/PDF 都以这块 DOM 为准。
 *  - 全局设置以 CSS 变量（--card-*）写入卡片根节点的内联样式；
 *  - 区块级样式覆盖写入对应区块节点的内联样式；
 *  - 用户高级 CSS 由 js/settings.js 以 <style> 最后注入，这里只预留 #card-user-css 容器。
 */
(function (global, factory) {
  var inBrowser = typeof global !== 'undefined' && typeof global.document !== 'undefined';
  var api = factory(inBrowser ? global : null);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.CardRender = api;
})(typeof window !== 'undefined' ? window : this, function (win) {
  'use strict';

  var doc = win ? win.document : null;
  var D = win && win.CardData ? win.CardData : (typeof require === 'function' && typeof module === 'object' ? require('./data.js') : null);

  /** 当前用户数据（供 getUserCss / renderCard 使用） */
  var state = null;
  /** 点击区块 / 标签时的定位回调（由 main.js 注入） */
  var locator = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function create(tag, className, html) {
    var el = doc.createElement(tag);
    if (className) el.className = className;
    if (html != null) el.innerHTML = html;
    return el;
  }

  /* ------------------------------------------------------------------ *
   * 全局设置 → CSS 变量
   * ------------------------------------------------------------------ */

  /** 设置项别名（用户写 CSS 时可以 --card-width 或 --accent 等，均可生效） */
  var VAR_ALIASES = {
    '--card-width': ['--width'],
    '--card-text': ['--text-color', '--accent'],
    '--card-bg': ['--bg'],
    '--card-tag-color': ['--tag-color'],
    '--card-tag-bg': ['--tag-bg'],
    '--card-tag-radius': ['--tag-radius'],
    '--card-tag-gap': ['--tag-gap'],
    '--card-block-gap': ['--gap'],
    '--card-radius': ['--radius'],
    '--card-font': ['--font-family']
  };

  /** 把全局设置转换为 CSS 变量表 */
  function computeVars(settings) {
    var s = settings || {};
    var num = function (v, def) { var n = Number(v); return isFinite(n) ? n : def; };
    var vars = {
      '--card-width': num(s.width, 460) + 'px',
      '--card-font': D ? D.fontCss(s.fontFamily) : 'sans-serif',
      '--card-font-size': num(s.fontSize, 15) + 'px',
      '--card-text': s.textColor || '#3b2f4a',
      '--card-radius': num(s.radius, 16) + 'px',
      '--card-block-radius': num(s.blockRadius, 10) + 'px',
      '--card-padding': num(s.padding, 22) + 'px',
      '--card-block-gap': num(s.blockGap, 14) + 'px',
      '--card-tag-gap': num(s.tagGap, 8) + 'px',
      '--card-align': s.align || 'left',
      '--card-bg': backgroundCss(s),
      '--card-block-bg': s.blockBg || 'transparent',
      '--card-block-border': s.blockBorder || 'transparent',
      '--card-tag-radius': num(s.tagRadius, 8) + 'px',
      '--card-tag-color': s.tagTextColor || '#5b3fa8',
      '--card-tag-bg': s.tagBg || '#efe9ff',
      '--card-tag-padding': s.tagPadding || '4px 10px',
      '--card-title-align': s.titleAlign || 'center'
    };
    return vars;
  }

  /** 背景：纯色 / 渐变 / 图片 */
  function backgroundCss(s) {
    if (s.bgType === 'gradient') {
      var angle = Number(s.bgAngle);
      if (!isFinite(angle)) angle = 150;
      return 'linear-gradient(' + angle + 'deg, ' + (s.bgColor || '#fdf6fb') + ', ' + (s.bgColor2 || '#eef2ff') + ')';
    }
    if (s.bgType === 'image' && s.bgImage) {
      var safeChars = /[()'"\\\n\r]/;
      var url = safeChars.test(s.bgImage) ? 'url("' + String(s.bgImage).replace(/"/g, '%22') + '")' : 'url("' + s.bgImage + '")';
      var size = s.bgFit === 'contain' ? 'contain' : (s.bgFit === 'auto' ? 'auto' : 'cover');
      return url + ' center / ' + size + ' no-repeat, ' + (s.bgColor || '#fdf6fb');
    }
    return s.bgColor || '#fdf6fb';
  }

  /* ------------------------------------------------------------------ *
   * 区块 → DOM
   * ------------------------------------------------------------------ */

  /** 构建单个区块节点 */
  function buildBlock(block) {
    var el = create('div', 'card-block card-block--' + block.kind + ' card-stack');
    el.setAttribute('data-block-id', block.id);
    el.setAttribute('data-kind', block.kind);
    if (block.label) {
      el.appendChild(create('div', 'card-label', esc(block.label)));
    }

    switch (block.kind) {
      case 'tags':
        el.appendChild(buildTags(block));
        break;
      case 'list':
        el.appendChild(buildItems(block));
        break;
      case 'text':
        el.appendChild(create('div', 'card-text', esc(block.text || '')));
        break;
      case 'image':
        el.appendChild(buildImage(block, 'card-image', '图片'));
        break;
      case 'imageTags':
      case 'imageList':
        el.appendChild(buildMediaRow(block));
        break;
      default:
        el.appendChild(create('div', 'card-text', ''));
    }
    return el;
  }

  /** 标签列表：小按钮式，按内容自动换行 */
  function buildTags(block) {
    var wrap = create('div', 'card-tags');
    (block.tags || []).forEach(function (tag, index) {
      var text = tag.text || '';
      var t = create('span', 'card-tag', esc(text));
      t.setAttribute('data-tag-id', tag.id);
      t.setAttribute('data-index', String(index));
      if (!text) t.classList.add('is-empty');
      if (tag.color) t.style.color = tag.color;
      if (tag.bg) t.style.background = tag.bg;
      t.title = text.length > 25 ? text : '';
      wrap.appendChild(t);
    });
    bindTagEvents(wrap);
    return wrap;
  }

  /** 条目列表：一行一条；有的行可显示「小框 + 大框」 */
  function buildItems(block) {
    var wrap = create('div', 'card-items');
    var showKeys = block.itemLayout !== 'full';   // 整行模式不显示小框
    (block.items || []).forEach(function (item) {
      var hasKey = showKeys && !!(item.key && String(item.key).trim());
      var row = create('div', 'card-item' + (hasKey ? ' card-item--key' : ' card-item--full'));
      row.setAttribute('data-item-id', item.id);
      if (hasKey) {
        row.appendChild(create('span', 'card-item__key', esc(item.key)));
      }
      row.appendChild(create('span', 'card-item__value', esc(item.value || '')));
      wrap.appendChild(row);
    });
    return wrap;
  }

  /** 图片节点；为空时带 is-empty 占位 */
  function buildImage(block, className, alt) {
    if (block.image) {
      var img = doc.createElement('img');
      img.className = className;
      img.src = block.image;
      img.alt = alt || '';
      img.loading = 'eager';
      img.decoding = 'sync';
      img.draggable = false;
      return img;
    }
    var ph = create('div', className + ' is-empty');
    ph.setAttribute('aria-hidden', 'true');
    return ph;
  }

  /** 左侧图片 + 右侧内容 */
  function buildMediaRow(block) {
    var row = create('div', 'card-media-row');
    var thumb = create('div', 'card-media-row__thumb');
    thumb.appendChild(buildImage(block, 'card-image', '配图'));
    if (!block.image) thumb.classList.add('is-empty');
    var body = create('div', 'card-media-row__body');
    if (block.kind === 'imageTags') body.appendChild(buildTags(block));
    else body.appendChild(buildItems(block));
    row.appendChild(thumb);
    row.appendChild(body);
    return row;
  }

  /** 区块样式覆盖 → 内联样式（只写用户真正设置过的项） */
  function applyBlockStyle(el, style) {
    if (!style) return;
    var map = {
      color: 'color',
      background: 'background',
      padding: 'padding',
      gap: 'gap',
      radius: 'border-radius',
      align: 'text-align'
    };
    Object.keys(map).forEach(function (key) {
      var v = style[key];
      if (v != null && String(v).trim() !== '') el.style.setProperty(map[key], String(v).trim());
    });
    var vars = {
      tagColor: '--card-tag-color',
      tagBg: '--card-tag-bg',
      imageWidth: '--card-media-w'
    };
    Object.keys(vars).forEach(function (key) {
      var v = style[key];
      if (v == null) return;                 // 字段缺失：保持默认，不能写成 "undefined"
      if (String(v).trim() === '') return;   // 留空：跟随全局
      if (key === 'imageWidth') {
        var n = Number(v);
        if (!isFinite(n) || n <= 0) return;
        el.style.setProperty(vars[key], Math.round(n) + 'px');
      } else {
        el.style.setProperty(vars[key], String(v).trim());
      }
    });
  }

  /** 判断区块是否有可显示内容（空区块不渲染，避免多余空白） */
  function blockIsEmpty(block) {
    switch (block.kind) {
      case 'tags':
      case 'imageTags':
        return !(block.tags || []).some(function (t) { return String(t.text || '').trim() !== ''; }) && (block.kind === 'imageTags' ? !block.image : true);
      case 'list':
      case 'imageList':
        return !(block.items || []).some(function (it) {
          return String(it.key || '').trim() !== '' || String(it.value || '').trim() !== '';
        }) && (block.kind === 'imageList' ? !block.image : true);
      case 'text':
        return String(block.text || '').trim() === '';
      case 'image':
        return !block.image;
      default:
        return true;
    }
  }

  /* ------------------------------------------------------------------ *
   * 卡片 DOM
   * ------------------------------------------------------------------ */

  /** 创建卡片骨架：卡片 > 内层（标题 + 区块）；用户样式容器放在最后 */
  function createCardElement(settings) {
    var root = create('div', 'card-root');
    var vars = computeVars(settings);
    Object.keys(vars).forEach(function (k) { root.style.setProperty(k, vars[k]); });
    var title = create('h1', 'card-title');
    if (settings && settings.titleVisible === false) title.hidden = true;
    var inner = create('div', 'card-inner');
    inner.appendChild(title);
    var blocks = create('div', 'card-stack');
    inner.appendChild(blocks);
    root.appendChild(inner);
    var userCss = doc.createElement('style');
    userCss.id = 'card-user-css';
    root.appendChild(userCss);
    return root;
  }

  /** 把数据渲染进指定卡片元素（增量渲染时只更新区块） */
  function renderInto(root, data) {
    if (!root || !data) return root;
    var settings = data.settings || {};
    var title = root.querySelector('.card-title');
    if (title) {
      title.textContent = data.title || settings.title || '';
      title.hidden = settings.titleVisible === false;
    }
    var host = root.querySelector('.card-stack');
    if (!host) return root;
    host.textContent = '';
    var shown = 0;
    (data.blocks || []).forEach(function (block) {
      if (!block || block.hidden) return;
      if (blockIsEmpty(block)) return;
      var el = buildBlock(block);
      applyBlockStyle(el, block.style);
      host.appendChild(el);
      shown++;
    });
    root.setAttribute('data-blocks', String(shown));
    return root;
  }

  /** 完整渲染：创建（或复用）卡片 DOM 并渲染数据 */
  function renderCard(data, root) {
    if (!doc || !data) return null;
    state = data;
    var settings = data.settings || {};
    if (!root) {
      root = createCardElement(settings);
    }
    // 每次渲染都刷新全局变量（宽度 / 颜色 / 字体等设置会即时生效）
    var vars = computeVars(settings);
    Object.keys(vars).forEach(function (k) { root.style.setProperty(k, vars[k]); });
    renderInto(root, data);
    applyUserCss(getUserCss());
    return root;
  }

  /* ------------------------------------------------------------------ *
   * 用户高级 CSS
   * ------------------------------------------------------------------ */

  function getUserCss() {
    return (state && state.settings && state.settings.userCss) || '';
  }

  /** 用户 CSS 最后注入卡片内部；语法错误时 console 提示但不影响页面 */
  function applyUserCss(cssText, root) {
    var target = root || (doc && doc.querySelector('.card-root'));
    if (!target) return;
    var old = target.querySelector('#card-user-css');
    if (old) old.parentNode.removeChild(old);
    var style = doc.createElement('style');
    style.id = 'card-user-css';
    style.setAttribute('data-scope', 'user');
    style.textContent = '\n' + (cssText || '') + '\n';
    target.appendChild(style);
    var Ctor = win.CSSStyleSheet;
    if (cssText && typeof win.console !== 'undefined' && Ctor && Ctor.prototype && typeof Ctor.prototype.replaceSync === 'function') {
      try {
        new Ctor().replaceSync(cssText);
      } catch (err) {
        // 不能抛出：错误只交给设置区的 CSS 校验提示
        win.console.warn('[用户 CSS] 存在语法问题：', err && err.message);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * 点击定位（预览 → 编辑器）
   * ------------------------------------------------------------------ */

  /** 设置定位回调 */
  function setLocator(fn) {
    locator = typeof fn === 'function' ? fn : null;
  }

  /** 找到最近的区块节点 */
  function closestBlock(node) {
    var el = node && node.nodeType === 1 ? node : (node && node.parentElement);
    while (el && el !== doc.body) {
      if (el.hasAttribute && el.hasAttribute('data-block-id')) return el;
      el = el.parentElement;
    }
    return null;
  }

  function bindTagEvents(wrap) {
    wrap.addEventListener('click', function (e) {
      var tagEl = e.target && e.target.closest ? e.target.closest('[data-tag-id]') : null;
      if (!tagEl || !locator) return;
      var blockEl = closestBlock(tagEl);
      locator({
        blockId: blockEl && blockEl.getAttribute('data-block-id'),
        tagId: tagEl.getAttribute('data-tag-id'),
        target: 'tag'
      });
    });
  }

  /** 在预览容器上绑定一次点击委托 */
  function attachLocator(container) {
    if (!container || container.__locatorBound) return;
    container.__locatorBound = true;
    container.addEventListener('click', function (e) {
      if (!locator) return;
      var tagEl = e.target.closest ? e.target.closest('[data-tag-id]') : null;
      var blockEl = closestBlock(e.target);
      if (!blockEl) return;
      e.preventDefault();
      locator({
        blockId: blockEl.getAttribute('data-block-id'),
        tagId: tagEl ? tagEl.getAttribute('data-tag-id') : null,
        target: tagEl ? 'tag' : 'block'
      });
    });
    container.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var blockEl = closestBlock(e.target);
      if (!blockEl || !locator) return;
      e.preventDefault();
      locator({ blockId: blockEl.getAttribute('data-block-id'), target: 'block' });
    });
  }

  /** 在预览中高亮定位到的区块（仅预览中的临时高亮，导出时会被移除） */
  function highlight(container, blockId, tagId) {
    if (!container) return null;
    container.querySelectorAll('.card-tag.is-located').forEach(function (n) { n.classList.remove('is-located'); });
    var el = blockId ? container.querySelector('[data-block-id="' + cssEscape(blockId) + '"]') : null;
    if (tagId && el) {
      var tag = el.querySelector('[data-tag-id="' + cssEscape(tagId) + '"]');
      if (tag) tag.classList.add('is-located');
    }
    return el;
  }

  /** 简易 CSS.escape 兼容 */
  function cssEscape(s) {
    if (win && win.CSS && typeof win.CSS.escape === 'function') return win.CSS.escape(s);
    return String(s).replace(/["\\]/g, '\\$&');
  }

  /** 等待卡片内所有图片加载完成（导出前调用，避免缺图） */
  function waitForImages(root, timeout) {
    if (!root) return Promise.resolve();
    var imgs = Array.prototype.slice.call(root.querySelectorAll('img'));
    if (!imgs.length) return Promise.resolve();
    return Promise.all(imgs.map(function (img) {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      if (img.complete) return Promise.resolve(); // 加载失败也不阻塞导出
      return new Promise(function (resolve) {
        var done = false;
        var finish = function () {
          if (done) return;
          done = true;
          img.removeEventListener('load', finish);
          img.removeEventListener('error', finish);
          resolve();
        };
        img.addEventListener('load', finish);
        img.addEventListener('error', finish);
        setTimeout(finish, timeout || 4000);
      });
    }));
  }

  return {
    esc: esc,
    computeVars: computeVars,
    backgroundCss: backgroundCss,
    buildBlock: buildBlock,
    applyBlockStyle: applyBlockStyle,
    blockIsEmpty: blockIsEmpty,
    createCardElement: createCardElement,
    renderCard: renderCard,
    renderInto: renderInto,
    getUserCss: getUserCss,
    applyUserCss: applyUserCss,
    setLocator: setLocator,
    attachLocator: attachLocator,
    highlight: highlight,
    waitForImages: waitForImages
  };
});
