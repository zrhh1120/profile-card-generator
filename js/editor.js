/*!
 * 自介条生成器 · js/editor.js
 * 编辑器区：添加区块（五种预制区 + 六种区块类型）、区块的增删改、排序、显隐、复制，
 * 以及每种区块的编辑表单与区块级样式覆盖。
 *
 * 数据操作统一走 CardMain.update()，保证「改数据 → 重渲染预览 → 自动保存」一条链路。
 */
(function (global, factory) {
  var inBrowser = typeof global !== 'undefined' && typeof global.document !== 'undefined';
  var api = factory(inBrowser ? global : null);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.CardEditor = api;
})(typeof window !== 'undefined' ? window : this, function (win) {
  'use strict';

  var doc = win ? win.document : null;
  var D = win && win.CardData;
  var R = win && win.CardRender;
  var MAIN = win && win.CardMain;

  var els = {};
  var options = { focus: null, notify: null };
  var selection = { blockId: null, tagId: null };
  var expanded = {};       // blockId -> 是否展开
  var styleOpen = {};      // blockId -> 是否展开样式
  var objectUrls = {};     // item key -> object URL（图片大小时临时预览用）

  var TYPE_ORDER = ['tags', 'list', 'text', 'image', 'imageTags', 'imageList'];
  /** 新建区块时的默认大标题（可随时在编辑器里改） */
  var TYPE_TITLES = {
    tags: '标签',
    list: '条目',
    text: '文本',
    image: '图片',
    imageTags: '图片标签',
    imageList: '图片条目'
  };

  /* ------------------------------------------------------------------ *
   * 工具
   * ------------------------------------------------------------------ */
  function toast(msg, type) {
    if (typeof options.notify === 'function') options.notify(msg, type);
  }

  function data() {
    return MAIN ? MAIN.getData() : null;
  }

  /** 统一的修改入口：mutator(data) 之后重渲染并保存 */
  function change(mutator, opts) {
    if (!MAIN) return;
    return MAIN.update(mutator, opts || {});
  }

  function findBlock(id) {
    var d = data();
    if (!d) return null;
    for (var i = 0; i < d.blocks.length; i++) if (d.blocks[i].id === id) return d.blocks[i];
    return null;
  }

  function findIndex(id) {
    var d = data();
    if (!d) return -1;
    for (var i = 0; i < d.blocks.length; i++) if (d.blocks[i].id === id) return i;
    return -1;
  }

  function blockTitle(block, index) {
    if (block.label && String(block.label).trim()) return String(block.label).trim();
    var type = D.BLOCK_TYPES[block.kind] || { name: '区块' };
    var extra = '';
    if (D.hasTags(block)) extra = (block.tags || []).length + ' 个标签';
    else if (D.hasEntries(block)) extra = (block.items || []).length + ' 条';
    else if (block.kind === 'text') {
      var t = String(block.text || '').trim();
      extra = t ? t.slice(0, 16) + (t.length > 16 ? '…' : '') : '空文本';
    } else if (block.kind === 'image') extra = block.image ? '已插入图片' : '未插入图片';
    return type.name + (extra ? ' · ' + extra : '');
  }

  function autoResize(textarea) {
    if (!textarea || textarea.tagName !== 'TEXTAREA') return;
    textarea.style.height = 'auto';
    textarea.style.height = Math.max(30, textarea.scrollHeight + 2) + 'px';
  }

  function el(tag, props, children) {
    var node = doc.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k === 'dataset') Object.keys(v).forEach(function (dk) { node.dataset[dk] = v[dk]; });
        else if (k.indexOf('on') === 0 && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else if (k in node && k !== 'list' && k !== 'type') {
          try { node[k] = v; } catch (e) { node.setAttribute(k, v); }
        } else node.setAttribute(k, v);
      });
    }
    (children || []).forEach(function (c) {
      if (c == null) return;
      node.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    });
    return node;
  }

  function iconBtn(label, title, onClick, extraClass) {
    var b = el('button', { type: 'button', class: 'icon-btn' + (extraClass ? ' ' + extraClass : ''), title: title, 'aria-label': title, text: label });
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      onClick(b);
    });
    return b;
  }

  /** 文本输入（带逐字输入防抖） */
  function textInput(value, onInput, attrs) {
    var input = el('input', Object.assign({ type: 'text', class: 'input', value: value == null ? '' : value }, attrs || {}));
    var timer = null;
    var typing = false;
    input.addEventListener('compositionstart', function () { typing = true; });
    input.addEventListener('compositionend', function () { typing = false; });
    input.addEventListener('input', function () {
      if (typing) return; // 中文输入法组字中不打断
      var v = input.value;
      clearTimeout(timer);
      timer = setTimeout(function () { onInput(v); }, 120);
    });
    input.addEventListener('change', function () {
      clearTimeout(timer);
      onInput(input.value);
    });
    return input;
  }

  /** 文本域：高度自适应 + 防抖 */
  function textArea(value, onInput, attrs) {
    var ta = el('textarea', Object.assign({ class: 'textarea', rows: 1 }, attrs || {}));
    ta.value = value == null ? '' : value;
    var timer = null;
    var typing = false;
    ta.addEventListener('compositionstart', function () { typing = true; });
    ta.addEventListener('compositionend', function () { typing = false; });
    ta.addEventListener('input', function () {
      autoResize(ta);
      if (typing) return;
      var v = ta.value;
      clearTimeout(timer);
      timer = setTimeout(function () { onInput(v); }, 140);
    });
    ta.addEventListener('change', function () {
      clearTimeout(timer);
      onInput(ta.value);
    });
    requestAnimationFrame(function () { autoResize(ta); });
    return ta;
  }

  /** 颜色输入：取色器 + 文本（文本可留空表示「跟随主题」） */
  function colorControl(value, onChange, placeholder) {
    var wrap = el('span', { class: 'color-field' });
    var picker = el('input', { type: 'color', class: 'input input--color', 'aria-label': '选择颜色' });
    var text = el('input', { type: 'text', class: 'input input--textcolor', placeholder: placeholder || '留空=默认', value: value || '' });
    var current = D.normalizeColor(value) || '#ffffff';
    picker.value = /^#[0-9a-f]{6}$/i.test(current) ? current : '#ffffff';
    picker.addEventListener('input', function () {
      text.value = picker.value;
      onChange(picker.value);
    });
    text.addEventListener('change', function () {
      var v = text.value.trim();
      if (v && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) {
        var n = D.normalizeColor(v);
        picker.value = n.length === 7 ? n : picker.value;
        text.value = n;
        onChange(n);
      } else if (v === '') {
        onChange('');
      } else {
        onChange(v);
      }
    });
    wrap.appendChild(picker);
    wrap.appendChild(text);
    return wrap;
  }

  /* ------------------------------------------------------------------ *
   * 挂载
   * ------------------------------------------------------------------ */

  function mount(root, opts) {
    options = Object.assign({}, options, opts || {});
    els.root = root;
    els.presets = root.querySelector('[data-role="presets"]');
    els.types = root.querySelector('[data-role="types"]');
    els.list = root.querySelector('[data-role="block-list"]');
    els.count = root.querySelector('[data-role="block-count"]');
    queryKeyFields();
    renderPresets();
    renderTypes();
    render();
  }

  function queryKeyFields() {
    if (!els.root) return;
    els.key = {
      title: els.root.querySelector('[data-role="title-input"]'),
      blockBg: els.root.querySelector('[data-role="quick-block-bg"]'),
      tagBg: els.root.querySelector('[data-role="quick-tag-bg"]'),
      tagColor: els.root.querySelector('[data-role="quick-tag-color"]')
    };
    if (els.key.title) {
      var t = null;
      var composing = false;
      els.key.title.addEventListener('compositionstart', function () { composing = true; });
      els.key.title.addEventListener('compositionend', function () { composing = false; });
      els.key.title.addEventListener('input', function () {
        clearTimeout(t);
        if (composing) return;
        var v = els.key.title.value;
        t = setTimeout(function () {
          change(function (d) { d.title = v; d.settings.title = v; }, { structural: true });
        }, 150);
      });
    }
  }

  /** 顶部快捷设置：区块背景 / 标签颜色（改的是全局设置，一键生效） */
  function bindQuickColors() {
    if (!els.root) return;
    if (els.root.__quickBound) return;
    els.root.__quickBound = true;
    if (els.key && els.key.blockBg) {
      els.key.blockBg.addEventListener('input', function () {
        change(function (d) { d.settings.blockBg = els.key.blockBg.value; });
      });
    }
    if (els.key && els.key.tagBg) {
      els.key.tagBg.addEventListener('input', function () {
        change(function (d) { d.settings.tagBg = els.key.tagBg.value; });
      });
    }
    if (els.key && els.key.tagColor) {
      els.key.tagColor.addEventListener('input', function () {
        change(function (d) { d.settings.tagTextColor = els.key.tagColor.value; });
      });
    }
  }

  function syncQuickColors() {
    var d = data();
    if (!d) return;
    if (els.key && els.key.title && doc.activeElement !== els.key.title) els.key.title.value = d.title || '';
    if (els.key && els.key.blockBg) els.key.blockBg.value = toHex(d.settings.blockBg) || '#ffffff';
    if (els.key && els.key.tagBg) els.key.tagBg.value = toHex(d.settings.tagBg) || '#efe9ff';
    if (els.key && els.key.tagColor) els.key.tagColor.value = toHex(d.settings.tagTextColor) || '#5b3fa8';
  }

  function toHex(v) {
    var s = String(v || '');
    var m = s.match(/^#([0-9a-f]{6})$/i);
    return m ? s : '';
  }

  /* ------------------------------------------------------------------ *
   * 添加：预制区 / 区块类型
   * ------------------------------------------------------------------ */
  function renderPresets() {
    if (!els.presets) return;
    els.presets.textContent = '';
    D.PRESETS.forEach(function (preset) {
      var btn = el('button', { type: 'button', class: 'preset-chip', title: '一键插入：' + preset.name }, [
        el('span', { text: preset.name }),
        el('small', { text: preset.desc })
      ]);
      btn.addEventListener('click', function () { addPreset(preset); });
      els.presets.appendChild(btn);
    });
  }

  function renderTypes() {
    if (!els.types) return;
    els.types.textContent = '';
    TYPE_ORDER.forEach(function (kind) {
      var meta = D.BLOCK_TYPES[kind];
      var btn = el('button', { type: 'button', class: 'type-card', title: '添加' + meta.name }, [
        el('span', { class: 'type-card__icon', text: meta.icon, 'aria-hidden': 'true' }),
        el('span', { class: 'type-card__name', text: meta.name }),
        el('span', { class: 'type-card__desc', text: meta.desc })
      ]);
      btn.addEventListener('click', function () { addType(kind); });
      els.types.appendChild(btn);
    });
  }

  function insertBlock(block) {
    change(function (d) { d.blocks.push(block); }, { structural: true });
    expanded[block.id] = true;
    select(block.id);
    render();
    toast('已添加：' + (D.BLOCK_TYPES[block.kind] ? D.BLOCK_TYPES[block.kind].name : '区块'), 'ok');
    scrollToBlock(block.id);
    if (options.focus) options.focus(block.id);
  }

  function addPreset(preset) {
    insertBlock(preset.build());
  }

  function addType(kind) {
    var block = D.newBlock(kind, { label: TYPE_TITLES[kind] || '区块' });
    if (kind === 'image' || kind === 'imageTags' || kind === 'imageList') {
      block.style.imageWidth = kind === 'image' ? '' : '96';
    }
    insertBlock(block);
  }

  /* ------------------------------------------------------------------ *
   * 区块操作：排序 / 显隐 / 复制 / 删除
   * ------------------------------------------------------------------ */
  function moveBlock(id, delta) {
    var from = findIndex(id);
    if (from < 0) return;
    var to = from + delta;
    var d = data();
    if (to < 0 || to >= d.blocks.length) {
      toast(delta < 0 ? '已经是第一个区块了' : '已经是最后一个区块了');
      return;
    }
    change(function (dd) {
      var b = dd.blocks.splice(from, 1)[0];
      dd.blocks.splice(to, 0, b);
    }, { structural: true });
    render();
    flash(id);
  }

  function toggleHidden(id) {
    var b = findBlock(id);
    if (!b) return;
    var next = !b.hidden;
    change(function () { b.hidden = next; }, { structural: true });
    render();
    toast(next ? '已隐藏（预览中不显示）' : '已显示');
  }

  function duplicateBlock(id) {
    var idx = findIndex(id);
    if (idx < 0) return;
    var d = data();
    var copy = D.clone(d.blocks[idx]);
    copy.id = D.uid('blk');
    if (Array.isArray(copy.tags)) copy.tags.forEach(function (t) { t.id = D.uid('tag'); });
    if (Array.isArray(copy.items)) copy.items.forEach(function (t) { t.id = D.uid('it'); });
    copy.hidden = false;
    change(function (dd) { dd.blocks.splice(idx + 1, 0, copy); }, { structural: true });
    expanded[copy.id] = true;
    select(copy.id);
    render();
    scrollToBlock(copy.id);
    toast('已复制区块', 'ok');
  }

  function deleteBlock(id) {
    var b = findBlock(id);
    if (!b) return;
    var name = blockTitle(b);
    if (!win.confirm('删除区块「' + name + '」？此操作不可撤销。')) return;
    change(function (d) {
      for (var i = 0; i < d.blocks.length; i++) {
        if (d.blocks[i].id === id) { d.blocks.splice(i, 1); break; }
      }
    }, { structural: true });
    delete expanded[id];
    delete styleOpen[id];
    if (selection.blockId === id) selection = { blockId: null, tagId: null };
    render();
    toast('已删除区块');
  }

  /** 元素滚动到可视区域（兼容不支持 scrollIntoView 的环境，失败不影响逻辑） */
  function scrollEl(node, opts) {
    if (!node) return;
    try {
      if (typeof node.scrollIntoView === 'function') node.scrollIntoView(opts || { block: 'center', behavior: 'smooth' });
    } catch (err) { /* 忽略滚动失败 */ }
  }

  function scrollToBlock(id) {
    if (!els.list) return;
    scrollEl(els.list.querySelector('[data-block-card="' + id + '"]'), { block: 'nearest', behavior: 'smooth' });
  }

  function flash(id) {
    if (!els.list) return;
    var card = els.list.querySelector('[data-block-card="' + id + '"]');
    if (!card) return;
    card.classList.remove('is-flash');
    void card.offsetWidth;
    card.classList.add('is-flash');
  }

  /** 从预览点选：选中并展开、滚动到编辑卡片，标签额外聚焦 */
  function select(id, tagId, opts) {
    if (!id || !findBlock(id)) return;
    if (tagId) expanded[id] = true;  // 点选某个标签时自动展开本区块
    selection.blockId = id;
    selection.tagId = tagId || null;
    if (!tagId) expanded[id] = expanded[id] === undefined ? true : expanded[id];
    if (tagId) expanded[id] = true;
    render();
    var card = els.list && els.list.querySelector('[data-block-card="' + id + '"]');
    if (card) {
      scrollEl(card, { block: 'center', behavior: 'smooth' });
      card.classList.add('is-selected');
    }
    if (tagId) {
      requestAnimationFrame(function () {
        var input = els.list.querySelector('[data-tag-input="' + tagId + '"]');
        if (input) {
          input.focus();
          try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* 忽略 */ }
        }
      });
    }
    if (opts && opts.focus) scrollEl(card, { block: 'center', behavior: 'smooth' });
  }

  /* ------------------------------------------------------------------ *
   * 渲染区块列表
   * ------------------------------------------------------------------ */
  function render() {
    var d = data();
    if (!d || !els.list) return;
    var focused = doc.activeElement;
    var focusKey = null;
    if (focused && els.list.contains(focused)) {
      if (focused.dataset && focused.dataset.tagInput) focusKey = ['tag', focused.dataset.tagInput];
      else if (focused.dataset && focused.dataset.itemValue) focusKey = ['itemValue', focused.dataset.itemValue];
      else if (focused.dataset && focused.dataset.itemKey) focusKey = ['itemKey', focused.dataset.itemKey];
      else if (focused.dataset && focused.dataset.textId) focusKey = ['text', focused.dataset.textId];
      // 记录光标位置，重渲染后还原
      if (focusKey && focused.selectionStart != null) focusKey.push(focused.selectionStart);
    }
    var scrollTop = els.list.scrollTop;

    els.list.textContent = '';
    d.blocks.forEach(function (block, index) {
      els.list.appendChild(buildBlockCard(block, index, d.blocks.length));
    });

    if (els.count) els.count.textContent = String(d.blocks.length);
    bindQuickColors();
    syncQuickColors();

    // 恢复输入焦点（避免侧重渲染后光标丢失）
    if (focusKey) {
      var sel = '[data-tag-input="' + focusKey[1] + '"]';
      if (focusKey[0] === 'itemValue') sel = '[data-item-value="' + focusKey[1] + '"]';
      if (focusKey[0] === 'itemKey') sel = '[data-item-key="' + focusKey[1] + '"]';
      if (focusKey[0] === 'text') sel = '[data-text-id="' + focusKey[1] + '"]';
      var again = els.list.querySelector(sel);
      if (again) {
        again.focus();
        try { if (focusKey[2] != null) again.setSelectionRange(focusKey[2], focusKey[2]); } catch (e) { /* 忽略 */ }
      }
    }
    els.list.scrollTop = scrollTop;
  }

  function buildBlockCard(block, index, total) {
    var isOpen = !!expanded[block.id];
    var type = D.BLOCK_TYPES[block.kind] || { name: '区块' };
    var card = el('section', {
      class: 'block-card' + (selection.blockId === block.id ? ' is-selected' : '') + (block.hidden ? ' is-hidden' : ''),
      dataset: { blockCard: block.id }
    });

    var head = el('div', { class: 'block-card__head' });
    head.appendChild(el('span', { class: 'block-card__index', text: String(index + 1) }));
    var titles = el('button', {
      type: 'button',
      class: 'block-card__titles',
      title: '展开 / 收起',
      style: 'background:none;border:0;padding:0;text-align:left;cursor:pointer;min-width:0'
    }, [
      el('span', { class: 'block-card__title', text: blockTitle(block, index) }),
      el('span', { class: 'block-card__sub', text: (isOpen ? '收起 ▴' : '展开 ▾') + ' · ' + type.name })
    ]);
    titles.setAttribute('aria-expanded', String(isOpen));
    titles.addEventListener('click', function () {
      expanded[block.id] = !isOpen;
      render();
    });
    head.appendChild(titles);

    var tools = el('div', { class: 'block-card__tools' });
    var up = iconBtn('↑', '上移', function () { moveBlock(block.id, -1); });
    up.disabled = index === 0;
    tools.appendChild(up);
    var down = iconBtn('↓', '下移', function () { moveBlock(block.id, 1); });
    down.disabled = index === total - 1;
    tools.appendChild(down);
    tools.appendChild(iconBtn(block.hidden ? '◌' : '◉', block.hidden ? '在预览中显示' : '在预览中隐藏', function () { toggleHidden(block.id); }, block.hidden ? '' : 'is-active'));
    tools.appendChild(iconBtn('⧉', '复制区块', function () { duplicateBlock(block.id); }));
    tools.appendChild(iconBtn('✕', '删除区块', function () { deleteBlock(block.id); }, 'icon-btn--danger'));
    head.appendChild(tools);
    card.appendChild(head);

    if (isOpen) {
      var body = el('div', { class: 'block-card__body' });
      body.appendChild(buildForm(block));
      body.appendChild(buildStyleBox(block));
      card.appendChild(body);
    } else if (block.hidden) {
      card.appendChild(el('div', { class: 'block-card__body', style: 'padding:8px 12px' }, [
        el('p', { class: 'hint', text: '该区块已隐藏，不会出现在预览和导出结果中。' })
      ]));
    }
    return card;
  }

  /* ------------------------------------------------------------------ *
   * 各类型表单
   * ------------------------------------------------------------------ */
  function sectionTitle(text, rightNodes) {
    var t = el('div', { class: 'block-section__title' }, [el('span', { text: text })]);
    if (rightNodes && rightNodes.length) {
      var row = el('div', { class: 'row' });
      rightNodes.forEach(function (n) { row.appendChild(n); });
      t.appendChild(row);
    }
    return t;
  }

  function addBtn(label) {
    return el('button', { type: 'button', class: 'btn btn--small', text: label });
  }

  /** 区块大标题：显示在区块上方（留空则不显示） */
  function titleEditor(block) {
    var box = el('div', { class: 'field' });
    box.appendChild(el('span', { text: '区块标题（显示在区块上方，可留空）' }));
    box.appendChild(textInput(block.label || '', function (v) {
      change(function () { block.label = String(v).slice(0, 20); });
    }, {
      class: 'input',
      maxlength: '20',
      placeholder: '如：基本信息 / 雷点 / 圈子',
      'aria-label': '区块标题'
    }));
    return box;
  }

  function buildForm(block) {
    var wrap = el('div', { class: 'block-section' });
    wrap.appendChild(titleEditor(block));
    switch (block.kind) {
      case 'tags':
      case 'imageTags':
        if (block.kind === 'imageTags') wrap.appendChild(imageFields(block));
        wrap.appendChild(tagsEditor(block));
        break;
      case 'list':
      case 'imageList':
        if (block.kind === 'imageList') wrap.appendChild(imageFields(block));
        wrap.appendChild(itemsEditor(block));
        break;
      case 'text':
        wrap.appendChild(textEditor(block));
        break;
      case 'image':
        wrap.appendChild(imageFields(block));
        break;
      default:
        wrap.appendChild(el('p', { class: 'hint', text: '未知区块类型' }));
    }
    return wrap;
  }

  /** 标签编辑器：单行输入（≤25 字），可设文字色 / 背景色，数量自由增减 */
  function tagsEditor(block) {
    var box = el('div', { class: 'block-section' });
    var add = addBtn('＋ 添加标签');
    add.addEventListener('click', function () {
      var newTag = { id: D.uid('tag'), text: '', color: '', bg: '' };
      change(function () { block.tags = block.tags || []; block.tags.push(newTag); });
      render();
      var input = els.list.querySelector('[data-tag-input="' + newTag.id + '"]');
      if (input) input.focus();
    });
    box.appendChild(sectionTitle('标签（每行一个，最多 ' + D.LABEL_MAX_LENGTH + ' 字）', [add]));

    // 用最新数据里的标签数组（引用可能因撤销/导入而更换）
    var tags = Array.isArray(block.tags) ? block.tags : [];
    if (!tags.length) box.appendChild(el('p', { class: 'hint', text: '暂无标签，点右上角「添加标签」。' }));

    tags.forEach(function (tag, idx) {
      var row = el('div', { class: 'tag-row' });
      var input = textInput(tag.text, function (v) {
        change(function () { tag.text = String(v).slice(0, D.LABEL_MAX_LENGTH); });
      }, { maxlength: String(D.LABEL_MAX_LENGTH), placeholder: '标签文字', dataset: { tagInput: tag.id }, 'aria-label': '第 ' + (idx + 1) + ' 个标签' });
      row.appendChild(input);
      row.appendChild(colorControl(tag.color, function (v) {
        change(function () { tag.color = v; });
      }, '文字色'));
      row.appendChild(colorControl(tag.bg, function (v) {
        change(function () { tag.bg = v; });
      }, '背景色'));
      row.appendChild(iconBtn('✕', '删除这个标签', function () {
        change(function (d) {
          for (var i = 0; i < d.blocks.length; i++) {
            if (d.blocks[i].id !== block.id) continue;
            var arr = d.blocks[i].tags;
            for (var j = 0; j < arr.length; j++) if (arr[j].id === tag.id) { arr.splice(j, 1); break; }
          }
        });
        render();
      }, 'icon-btn--danger'));
      box.appendChild(row);
    });
    return box;
  }

  /** 条目编辑器：一行一条；可切换「整行大框」或「小框 + 大框」 */
  function itemsEditor(block) {
    var box = el('div', { class: 'block-section' });
    // 布局持久化在数据里（itemLayout），不再靠「有没有填小框」临时推断
    var hasKey = (block.items || []).some(function (it) { return it.key && String(it.key).trim(); });
    var currentMode = block.itemLayout === 'key' || block.itemLayout === 'full'
      ? block.itemLayout
      : (hasKey ? 'key' : 'full');
    var seg = el('div', { class: 'segmented', role: 'group', 'aria-label': '条目布局' });
    [['full', '整行大框'], ['key', '小框 + 大框']].forEach(function (opt) {
      var b = el('button', { type: 'button', text: opt[1], 'aria-pressed': String(currentMode === opt[0]) });
      b.addEventListener('click', function () {
        if (currentMode === opt[0]) return;
        currentMode = opt[0];
        // 只改布局，保留已经填过的小框内容，随时可以切回来
        change(function () { block.itemLayout = opt[0]; }, { structural: true });
        render();
      });
      seg.appendChild(b);
    });

    var add = addBtn('＋ 添加条目');
    add.addEventListener('click', function () {
      var it = { id: D.uid('it'), key: '', value: '' };
      change(function () { block.items.push(it); });
      render();
      var target = els.list.querySelector(currentMode === 'key' ? '[data-item-key="' + it.id + '"]' : '[data-item-value="' + it.id + '"]');
      if (target) target.focus();
    });

    var headRow = el('div', { class: 'row' }, [seg, el('span', { class: 'grow' }), add]);
    box.appendChild(headRow);

    if (!block.items.length) box.appendChild(el('p', { class: 'hint', text: '暂无条目，点「添加条目」。' }));

    block.items.forEach(function (item, idx) {
      var useKey = currentMode === 'key';
      var row = el('div', { class: 'item-row ' + (useKey ? 'item-row--key' : 'item-row--full') });
      if (useKey) {
        row.appendChild(textInput(item.key, function (v) {
          change(function () { item.key = v; });
        }, { class: 'input input--key', placeholder: '小框（如 CN）', dataset: { itemKey: item.id }, 'aria-label': '第 ' + (idx + 1) + ' 条的名称' }));
      }
      var ta = textArea(item.value, function (v) {
        change(function () { item.value = v; });
      }, { placeholder: useKey ? '内容（可换行）' : '整行内容（可换行）', rows: 1, 'aria-label': '第 ' + (idx + 1) + ' 条的内容', dataset: {} });
      ta.dataset.itemValue = item.id;
      // 内容区高度自适应
      ta.addEventListener('input', function () { autoResize(ta); });
      row.appendChild(ta);
      var tools = el('div', { class: 'item-row__tools' });
      tools.appendChild(iconBtn('↑', '上移', function () {
        moveItem(block, idx, -1);
      }));
      tools.appendChild(iconBtn('↓', '下移', function () {
        moveItem(block, idx, 1);
      }));
      tools.appendChild(iconBtn('✕', '删除这条', function () {
        change(function (d) {
          for (var i = 0; i < d.blocks.length; i++) {
            if (d.blocks[i].id !== block.id) continue;
            var arr = d.blocks[i].items;
            for (var j = 0; j < arr.length; j++) if (arr[j].id === item.id) { arr.splice(j, 1); break; }
          }
        });
        render();
      }, 'icon-btn--danger'));
      tools.children[0].disabled = idx === 0;
      tools.children[1].disabled = idx === block.items.length - 1;
      row.appendChild(tools);
      box.appendChild(row);
    });
    return box;
  }

  function moveItem(block, idx, delta) {
    var to = idx + delta;
    if (to < 0 || to >= block.items.length) return;
    change(function () {
      var it = block.items.splice(idx, 1)[0];
      block.items.splice(to, 0, it);
    });
    render();
  }

  /** 文本编辑器：一个大文本框，宽高自适应 */
  function textEditor(block) {
    var box = el('div', { class: 'block-section' });
    box.appendChild(sectionTitle('文本内容（可换行）'));
    var ta = textArea(block.text, function (v) {
      change(function () { block.text = v; });
    }, { class: 'textarea', rows: 4, placeholder: '写点什么…', style: 'min-height:96px', dataset: { textId: block.id } });
    box.appendChild(ta);
    return box;
  }

  /** 图片字段：本地上传 / 粘贴 / 拖拽；过大自动压缩 */
  function imageFields(block) {
    var box = el('div', { class: 'block-section' });
    var isWide = block.kind === 'image';
    box.appendChild(sectionTitle('图片'));

    var previewWrap = el('div', { class: 'image-thumb' + (isWide ? ' image-thumb--wide' : '') });
    if (block.image) {
      var img = el('img', { src: block.image, alt: '图片预览' });
      previewWrap.appendChild(img);
    } else {
      previewWrap.appendChild(el('span', { text: '暂无图片' }));
    }

    var drop = el('div', {
      class: 'image-drop',
      tabindex: '0',
      role: 'button',
      'aria-label': '点击或拖拽图片到这里上传'
    }, [
      el('strong', { text: '点击上传图片' }),
      el('span', { text: '也可直接把图片拖进来、粘贴（Ctrl+V）' }),
      el('span', { class: 'hint', text: '支持常见图片格式，超过 ' + D.IMAGE_MAX_SIDE + 'px 会自动压缩' })
    ]);

    var fileInput = el('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    var uploadBtn = el('button', { type: 'button', class: 'btn btn--small', text: '选择图片' });
    var pasteBtn = el('button', { type: 'button', class: 'btn btn--small', text: '粘贴图片' });
    var clearBtn = el('button', { type: 'button', class: 'btn btn--small btn--danger', text: '清除图片' });
    clearBtn.disabled = !block.image;

    var applyImage = function (dataUrl, info) {
      change(function () { block.image = dataUrl; });
      render();
      if (info && info.compressed) toast('图片已压缩（' + info.origW + '×' + info.origH + ' → ' + info.w + '×' + info.h + '）', 'ok');
      else toast('图片已插入', 'ok');
    };

    var handleFile = function (file) {
      if (!file) return;
      if (!/^image\//.test(file.type)) {
        toast('请选择图片文件', 'error');
        return;
      }
      MAIN.readImageFile(file).then(function (res) {
        applyImage(res.dataUrl, res);
      }).catch(function (err) {
        toast('图片读取失败：' + (err && err.message ? err.message : err), 'error');
      });
    };

    // 文件选择 / 点击上传 / 拖拽
    fileInput.addEventListener('change', function () {
      handleFile(fileInput.files && fileInput.files[0]);
      fileInput.value = '';
    });
    var openPicker = function (e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      fileInput.click();
    };
    uploadBtn.addEventListener('click', openPicker);
    drop.addEventListener('click', openPicker);
    drop.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') openPicker(e);
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) {
        e.preventDefault();
        drop.classList.add('is-drop');
        previewWrap.classList.add('is-drop');
      });
      previewWrap.addEventListener(ev, function (e) {
        e.preventDefault();
        drop.classList.add('is-drop');
        previewWrap.classList.add('is-drop');
      });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      drop.addEventListener(ev, function (e) {
        e.preventDefault();
        drop.classList.remove('is-drop');
        previewWrap.classList.remove('is-drop');
        if (ev === 'drop' && e.dataTransfer) handleFile(e.dataTransfer.files && e.dataTransfer.files[0]);
      });
      previewWrap.addEventListener(ev, function (e) {
        e.preventDefault();
        drop.classList.remove('is-drop');
        previewWrap.classList.remove('is-drop');
        if (ev === 'drop' && e.dataTransfer) handleFile(e.dataTransfer.files && e.dataTransfer.files[0]);
      });
    });
    // 粘贴：聚焦本区块时将剪贴板里的图片贴进来
    var pasteHandler = function (e) {
      var items = (e.clipboardData && e.clipboardData.items) || [];
      for (var i = 0; i < items.length; i++) {
        if (items[i].type && items[i].type.indexOf('image/') === 0) {
          var file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            handleFile(file);
            return;
          }
        }
      }
    };
    box.addEventListener('focusin', function () { doc.addEventListener('paste', pasteHandler); });
    box.addEventListener('focusout', function () { setTimeout(function () { doc.removeEventListener('paste', pasteHandler); }, 0); });
    box.__pasteHandler = pasteHandler;

    pasteBtn.addEventListener('click', function () {
      doc.addEventListener('paste', pasteHandler, { once: true });
      toast('请按 Ctrl+V（或长按粘贴）把图片粘到页面上');
      box.focus();
    });
    clearBtn.addEventListener('click', function () {
      change(function () { block.image = ''; });
      render();
      toast('已清除图片');
    });

    var layout = el('div', { class: 'image-field' }, [previewWrap, drop]);
    box.appendChild(layout);
    box.appendChild(el('div', { class: 'row row--tight' }, [uploadBtn, pasteBtn, clearBtn, fileInput]));
    return box;
  }

  /* ------------------------------------------------------------------ *
   * 区块样式覆盖
   * ------------------------------------------------------------------ */
  function applyStyle(key, value) {
    return function (id) {
      change(function (d) {
        for (var i = 0; i < d.blocks.length; i++) {
          if (d.blocks[i].id !== id) continue;
          var b = d.blocks[i];
          if (!b.style) b.style = D.defaultBlockStyle();
          b.style[key] = value;
        }
      });
    };
  }

  function buildStyleBox(block) {
    var details = el('details', { class: 'style-box' });
    if (styleOpen[block.id]) details.setAttribute('open', '');
    details.addEventListener('toggle', function () { styleOpen[block.id] = details.open; });
    details.appendChild(el('summary', { text: '本区块样式覆盖（可选，留空即跟随全局）' }));
    var body = el('div', { class: 'style-body' });
    var grid = el('div', { class: 'style-grid' });
    var style = block.style || {};

    var fields = [];
    if (D.hasTags(block)) {
      fields.push(['标签文字色', 'tagColor', 'color']);
      fields.push(['标签背景色', 'tagBg', 'color']);
    }
    if (D.hasEntries(block) || block.kind === 'text') fields.push(['文字颜色', 'color', 'color']);
    fields.push(['区块背景', 'background', 'text']);
    fields.push(['内边距', 'padding', 'text']);
    fields.push(['区块间距', 'gap', 'text']);
    fields.push(['圆角', 'radius', 'text']);
    if (block.kind === 'imageTags' || block.kind === 'imageList') fields.push(['左侧图片宽度', 'imageWidth', 'number']);

    fields.forEach(function (f) {
      var key = f[1];
      var label = f[0];
      var box = el('div', { class: 'field' }, [el('span', { text: label })]);
      if (f[2] === 'color') {
        var c = colorControl(style[key] || '', (function (k) {
          return function (v) { applyStyle(k, v)(block.id); };
        })(key), '跟随主题');
        box.appendChild(c);
      } else if (f[2] === 'number') {
        var n = el('input', { type: 'number', class: 'input input--sm', min: '32', max: '320', step: '1', value: style[key] || '', placeholder: '默认 96' });
        n.addEventListener('change', function () {
          change(function () { block.style.imageWidth = n.value === '' ? '' : String(Math.max(32, Math.min(320, Number(n.value) || 96))); });
        });
        box.appendChild(n);
      } else {
        var t = textInput(style[key] || '', (function (k) {
          return function (v) { applyStyle(k, v)(block.id); };
        })(key), { class: 'input input--sm', placeholder: placeholderFor(key) });
        box.appendChild(t);
      }
      grid.appendChild(box);
    });

    // 对齐方式
    var alignSeg = el('div', { class: 'segmented', role: 'group', 'aria-label': '区块对齐方式' });
    [['', '默认'], ['left', '左'], ['center', '中'], ['right', '右']].forEach(function (a) {
      var b = el('button', { type: 'button', text: a[1], 'aria-pressed': String((style.align || '') === a[0]) });
      b.addEventListener('click', function () {
        applyStyle('align', a[0])(block.id);
        render();
      });
      alignSeg.appendChild(b);
    });
    var alignBox = el('div', { class: 'field' }, [el('span', { text: '内容对齐' }), alignSeg]);
    grid.appendChild(alignBox);

    var input = el('input', { type: 'text', class: 'input input--sm', readonly: '', value: '[data-block-id="' + block.id + '"]', title: '复制这段选择器到设置区的高级 CSS 里使用' });
    var copyBtn = el('button', { type: 'button', class: 'btn btn--small', text: '复制选择器' });
    copyBtn.addEventListener('click', function () {
      if (MAIN && MAIN.copyText) MAIN.copyText(input.value).then(function () { toast('已复制选择器', 'ok'); });
    });

    var extra = el('div', { class: 'stack stack--tight' }, [
      el('div', { class: 'field', style: 'grid-template-columns:minmax(0,1fr)' }, [el('span', { text: '更多样式？在「设置区 → 高级 CSS」里用选择器定位本区块：' }), input]),
      el('div', { class: 'row row--tight' }, [copyBtn,
        el('button', {
          type: 'button', class: 'btn btn--small', text: '去高级 CSS 写样式', onclick: function () {
            if (MAIN) MAIN.switchTab('settings');
            setTimeout(function () {
              var prefill = '\n[data-block-id="' + block.id + '"] {\n  \n}\n';
              if (MAIN && MAIN.insertUserCss) MAIN.insertUserCss(prefill);
            }, 60);
          }
        })
      ])
    ]);

    var resetBtn = el('button', { type: 'button', class: 'btn btn--small btn--ghost', text: '清除本区块覆盖' });
    resetBtn.addEventListener('click', function () {
      change(function () { block.style = D.defaultBlockStyle(); });
      styleOpen[block.id] = false;
      render();
      toast('已恢复该区块的全局样式');
    });

    body.appendChild(grid);
    body.appendChild(extra);
    body.appendChild(resetBtn);
    details.appendChild(body);
    return details;
  }

  function placeholderFor(key) {
    var map = {
      background: '如 #ffffff 或 rgba(255,255,255,.6)',
      padding: '如 8px 12px',
      gap: '如 10px',
      radius: '如 12px'
    };
    return map[key] || '留空=默认';
  }

  return {
    mount: mount,
    render: render,
    select: select,
    addPreset: addPreset,
    addType: addType,
    moveBlock: moveBlock,
    getSelection: function () { return Object.assign({}, selection); },
    /** 供设置区/数据区刷新后同步快捷输入 */
    sync: function () { syncQuickColors(); }
  };
});
