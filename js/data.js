/*!
 * 自介条生成器 · js/data.js
 * 默认数据、数据结构、区块类型元数据与通用工具函数。
 * 本文件不依赖 DOM，可独立在 Node 中加载用于校验。
 */
(function (global, factory) {
  var api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (global) global.CardData = api;
})(typeof window !== 'undefined' ? window : this, function (global) {
  'use strict';

  /** 数据格式版本：结构变化时递增，loadData 会按需迁移/补全 */
  var VERSION = 2;
  /** 本地存储键名（换版本会换键：旧存档不再自动加载，回到空白默认） */
  var STORAGE_KEY = 'profileCardGenerator.v2';
  /** 标签文字最大长度 */
  var LABEL_MAX_LENGTH = 25;
  /** 图片最长边上限（像素），超过会自动压缩，避免 localStorage / 导出体积过大 */
  var IMAGE_MAX_SIDE = 1400;

  var uidCounter = 0;

  /** 生成唯一的区块 / 字段 ID */
  function uid(prefix) {
    uidCounter = (uidCounter + 1) % 100000;
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + uidCounter.toString(36) +
      Math.random().toString(36).slice(2, 6);
  }

  /** 深拷贝（数据中只有 JSON 兼容值） */
  function clone(value) {
    if (value === undefined) return undefined;
    try {
      return JSON.parse(JSON.stringify(value));
    } catch (err) {
      return value;
    }
  }

  /**
   * 合并默认值：用户数据里缺失的字段用默认值补齐，数组与对象不共享引用。
   * 默认值含特殊处理：defaults.tint 为空串时表示「深拷贝用户值」，否则用默认值覆盖/补足。
   */
  function withDefaults(user, defaults) {
    var out = clone(defaults) || {};
    user = user || {};
    Object.keys(user).forEach(function (key) {
      var v = user[key];
      if (v === undefined) return;
      if (Array.isArray(v)) {
        out[key] = clone(v);
      } else if (v && typeof v === 'object') {
        var base = (defaults && defaults[key] && typeof defaults[key] === 'object' && !Array.isArray(defaults[key]))
          ? defaults[key] : {};
        out[key] = withDefaults(v, base);
      } else {
        out[key] = v;
      }
    });
    // tint 为空串：沿用用户值，不做类型覆盖
    if (defaults && defaults.tint === '' && user.tint == null) out.tint = '';
    return out;
  }

  /** 规范化为 CSS 颜色（支持 #rgb / #rrggbb），失败返回空串 */
  function normalizeColor(value) {
    if (value == null) return '';
    var v = String(value).trim();
    if (v === '') return '';
    if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) {
      if (v.length === 4) {
        v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
      }
      return v.toLowerCase();
    }
    return v;
  }

  /* ------------------------------------------------------------------ *
   * 区块类型元数据（编辑器表单与渲染共用）
   * ------------------------------------------------------------------ */
  var BLOCK_TYPES = {
    tags: { name: '普通标签式', desc: '多个小标签，自动换行', icon: '☷' },
    list: { name: '普通条目式', desc: '一行一条，可整行或「小框 + 大框」', icon: '☰' },
    text: { name: '普通文本式', desc: '一个可换行的大文本框', icon: '¶' },
    image: { name: '图片式', desc: '一整张图片，按原比例自适应', icon: '▣' },
    imageTags: { name: '图片标签式', desc: '左侧小图 + 右侧标签', icon: '◲' },
    imageList: { name: '图片条目式', desc: '左侧小图 + 右侧条目', icon: '◳' }
  };

  /** 区块是否内部含有「标签」 */
  function hasTags(block) {
    return !!block && (block.kind === 'tags' || block.kind === 'imageTags');
  }
  /** 区块是否内部含有「条目」 */
  function hasEntries(block) {
    return !!block && (block.kind === 'list' || block.kind === 'imageList');
  }

  /** 各类型区块的默认样式覆盖字段 */
  function defaultBlockStyle() {
    return {
      color: '',
      background: '',
      padding: '',
      gap: '',
      radius: '',
      align: '',
      tagColor: '',
      tagBg: '',
      imageWidth: ''
    };
  }

  /** 新建一个空区块（带默认样式覆盖） */
  function newBlock(kind, extra) {
    var block = {
      id: uid('blk'),
      kind: kind,
      hidden: false,
      style: defaultBlockStyle()
    };
    if (hasTags(block)) block.tags = [];
    if (hasEntries(block)) {
      block.items = [];
      // 条目布局：full = 整行大框；key = 小框 + 大框
      block.itemLayout = 'full';
    }
    if (kind === 'text') block.text = '';
    if (kind === 'image') block.image = '';
    if (kind === 'imageTags' || kind === 'imageList') block.image = '';
    if (extra && typeof extra === 'object') {
      Object.keys(extra).forEach(function (k) { block[k] = extra[k]; });
    }
    return block;
  }

  /* ------------------------------------------------------------------ *
   * 预制区（添加区块时一键插入）
   * ------------------------------------------------------------------ */
  /**
   * 默认资料：全部留空。
   * 打开工具时是一张空白自介条，由使用者自己填写；
   * 「预制区」插入的也是空模板（字段名保留，方便直接填值）。
   */
  var DEFAULT_PROFILE = {
    cn: '',
    birthday: '',
    mbti: '',
    mainCircle: '',
    tags: [],
    dislikes: [],
    circles: [
      { key: '主圈', value: '' },
      { key: '所在圈子', value: '' },
      { key: '喜好', value: '' }
    ],
    favorites: '',
    ships: '',
    note: ''
  };

  function tagList(list) {
    return list.map(function (t) {
      return { id: uid('tag'), text: t, color: '', bg: '' };
    });
  }

  function itemList(list) {
    return list.map(function (it) {
      return { id: uid('it'), key: it.key, value: it.value };
    });
  }

  var PRESETS = [
    {
      id: 'profile',
      name: '个人资料区',
      desc: '头像 + CN / 生日 / MBTI 等字段',
      build: function () {
        var b = newBlock('imageList', { image: '', label: '基本信息', itemLayout: 'key' });
        b.items = itemList([
          { key: 'CN', value: DEFAULT_PROFILE.cn },
          { key: '生日', value: DEFAULT_PROFILE.birthday },
          { key: 'MBTI', value: DEFAULT_PROFILE.mbti },
          { key: '主圈', value: DEFAULT_PROFILE.mainCircle }
        ]);
        b.style.imageWidth = '96';
        return b;
      }
    },
    {
      id: 'tags',
      name: '标签',
      desc: '普通标签式',
      build: function () {
        var b = newBlock('tags', { label: '标签' });
        b.tags = tagList(DEFAULT_PROFILE.tags);
        return b;
      }
    },
    {
      id: 'dislikes',
      name: '雷点',
      desc: '普通标签式',
      build: function () {
        var b = newBlock('tags', { label: '雷点' });
        b.tags = tagList(DEFAULT_PROFILE.dislikes);
        return b;
      }
    },
    {
      id: 'circles',
      name: '圈子列表',
      desc: '普通条目式',
      build: function () {
        var b = newBlock('list', { label: '圈子', itemLayout: 'key' });
        b.items = itemList(DEFAULT_PROFILE.circles);
        return b;
      }
    },
    {
      id: 'note',
      name: '备注',
      desc: '普通文本式',
      build: function () {
        var b = newBlock('text', { label: '备注' });
        b.text = DEFAULT_PROFILE.note;
        return b;
      }
    },
    {
      id: 'favorites',
      name: '主推 / 主CP',
      desc: '普通文本式或条目式',
      build: function () {
        var b = newBlock('list', { label: '主推 / 主CP', itemLayout: 'key' });
        b.items = itemList([
          { key: '主推', value: DEFAULT_PROFILE.favorites },
          { key: '主CP', value: DEFAULT_PROFILE.ships }
        ]);
        return b;
      }
    }
  ];

  /* ------------------------------------------------------------------ *
   * 全局默认设置
   * ------------------------------------------------------------------ */
  var DEFAULT_SETTINGS = {
    title: '自介条',            // 标题文字
    width: 460,                 // 默认宽度（px）
    fontFamily: 'sans',         // 字体档位，见 FONT_OPTIONS
    fontSize: 15,               // 基础字号
    textColor: '#3b2f4a',       // 文字颜色
    radius: 16,                 // 卡片圆角
    blockRadius: 10,            // 区块圆角
    padding: 22,                // 卡片内边距
    blockGap: 14,               // 区块间距
    tagGap: 8,                  // 标签间距
    align: 'left',              // 内容对齐方式
    bgType: 'gradient',         // 背景类型：solid / gradient / image
    bgColor: '#fdf6fb',
    bgColor2: '#eef2ff',
    bgAngle: 150,
    bgImage: '',                // 背景图片（data URL）
    bgFit: 'cover',
    titleVisible: true,
    titleAlign: 'center',
    blockBg: 'rgba(255,255,255,0.78)',   // 区块背景色（支持透明）
    blockBorder: 'rgba(255,255,255,0.9)',
    tagRadius: 8,
    tagTextColor: '#5b3fa8',
    tagBg: '#efe9ff',
    tagPadding: '4px 10px',     // 标签左右内边距简写（上下固定居中）
    userCss: ''                 // 高级 CSS（用户样式，最后注入）
  };

  /** 字体选项：只使用系统自带字体，保证离线 */
  var FONT_OPTIONS = [
    { id: 'sans', name: '系统黑体', css: '"PingFang SC","HarmonyOS Sans SC","Noto Sans CJK SC","Microsoft YaHei","Helvetica Neue",Arial,sans-serif' },
    { id: 'serif', name: '宋体 / 衬线', css: '"Songti SC","Noto Serif CJK SC","SimSun",Georgia,serif' },
    { id: 'round', name: '圆体', css: '"Yuanti SC","HarmonyOS Sans SC","PingFang SC","Microsoft YaHei",sans-serif' },
    { id: 'hand', name: '手写', css: '"Kaiti SC","STKaiti","KaiTi","PingFang SC",cursive' },
    { id: 'mono', name: '等宽', css: '"SFMono-Regular",Consolas,"Noto Sans Mono CJK SC",monospace' }
  ];

  function fontCss(id) {
    for (var i = 0; i < FONT_OPTIONS.length; i++) {
      if (FONT_OPTIONS[i].id === id) return FONT_OPTIONS[i].css;
    }
    return FONT_OPTIONS[0].css;
  }

  /** 默认完整数据（深拷贝，避免被改动） */
  function createDefaultData() {
    var data = {
      version: VERSION,
      title: DEFAULT_SETTINGS.title,
      settings: clone(DEFAULT_SETTINGS),
      // 默认不放任何区块：打开即是空白，由使用者按需添加
      blocks: [],
      meta: {
        updatedAt: new Date().toISOString()
      }
    };
    return data;
  }

  /* ------------------------------------------------------------------ *
   * 校验与迁移
   * ------------------------------------------------------------------ */

  /** 把「未知类型 / 缺字段」的区块修复成可用结构，返回新对象 */
  function normalizeBlock(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var kind = raw.kind;
    if (!BLOCK_TYPES[kind]) return null;
    var b = newBlock(kind);
    b.id = typeof raw.id === 'string' && raw.id ? raw.id : b.id;
    b.hidden = !!raw.hidden;
    b.style = withDefaults(raw.style || {}, defaultBlockStyle());
    if (hasTags(b)) {
      var tags = Array.isArray(raw.tags) ? raw.tags : [];
      b.tags = tags.map(function (t) {
        if (typeof t === 'string') return { id: uid('tag'), text: t.slice(0, LABEL_MAX_LENGTH), color: '', bg: '' };
        t = t || {};
        return {
          id: typeof t.id === 'string' ? t.id : uid('tag'),
          text: String(t.text == null ? '' : t.text).slice(0, LABEL_MAX_LENGTH),
          color: normalizeColor(t.color),
          bg: normalizeColor(t.bg)
        };
      });
    }
    if (hasEntries(b)) {
      var items = Array.isArray(raw.items) ? raw.items : [];
      // 旧数据没有 itemLayout 时，按「是否存在小框名」推断
      var inferred = items.some(function (it) { return it && it.key && String(it.key).trim(); }) ? 'key' : 'full';
      b.itemLayout = raw.itemLayout === 'key' || raw.itemLayout === 'full' ? raw.itemLayout : inferred;
      b.items = items.map(function (it) {
        it = it || {};
        return {
          id: typeof it.id === 'string' ? it.id : uid('it'),
          key: String(it.key == null ? '' : it.key),
          value: String(it.value == null ? '' : it.value)
        };
      });
    }
    if (kind === 'text') b.text = String(raw.text == null ? '' : raw.text);
    if (kind === 'image' || kind === 'imageTags' || kind === 'imageList') {
      b.image = typeof raw.image === 'string' ? raw.image : '';
    }
    if (raw.label != null) b.label = String(raw.label);
    return b;
  }

  /**
   * 校验并补全一份导出/导入的数据。
   * 返回 { data, warnings }，无法解析时抛错。
   */
  function normalizeData(raw) {
    var warnings = [];
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw);
      } catch (err) {
        throw new Error('不是合法的 JSON 文件');
      }
    }
    // 兼容「区块数组」或旧版的 data.content
    if (Array.isArray(raw)) raw = { blocks: raw };
    if (!raw || typeof raw !== 'object') throw new Error('数据格式不正确');
    if (Array.isArray(raw.content) && !Array.isArray(raw.blocks)) raw = { blocks: raw.content, settings: raw.settings, title: raw.title };

    var settings = withDefaults(raw.settings || raw.global || {}, DEFAULT_SETTINGS);
    if (raw.title != null) settings.title = String(raw.title);
    if (!isFinite(Number(settings.width))) settings.width = DEFAULT_SETTINGS.width;
    settings.width = Math.min(1200, Math.max(240, Math.round(Number(settings.width))));
    settings.fontSize = Math.min(40, Math.max(8, Number(settings.fontSize) || DEFAULT_SETTINGS.fontSize));

    var blocks = [];
    (Array.isArray(raw.blocks) ? raw.blocks : []).forEach(function (b, i) {
      var nb = normalizeBlock(b);
      if (nb) blocks.push(nb);
      else warnings.push('第 ' + (i + 1) + ' 个区块类型无法识别，已跳过');
    });

    var data = {
      version: VERSION,
      title: settings.title,
      settings: settings,
      blocks: blocks,
      meta: raw.meta && typeof raw.meta === 'object' ? raw.meta : {}
    };
    return { data: data, warnings: warnings };
  }

  /** 统计展示用摘要 */
  function summarize(data) {
    var visible = 0;
    (data.blocks || []).forEach(function (b) { if (!b.hidden) visible++; });
    return {
      blocks: (data.blocks || []).length,
      visible: visible,
      title: data.title || '',
      width: data.settings && data.settings.width
    };
  }

  return {
    VERSION: VERSION,
    STORAGE_KEY: STORAGE_KEY,
    LABEL_MAX_LENGTH: LABEL_MAX_LENGTH,
    IMAGE_MAX_SIDE: IMAGE_MAX_SIDE,
    BLOCK_TYPES: BLOCK_TYPES,
    PRESETS: PRESETS,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    FONT_OPTIONS: FONT_OPTIONS,
    uid: uid,
    clone: clone,
    withDefaults: withDefaults,
    normalizeColor: normalizeColor,
    hasTags: hasTags,
    hasEntries: hasEntries,
    newBlock: newBlock,
    defaultBlockStyle: defaultBlockStyle,
    fontCss: fontCss,
    createDefaultData: createDefaultData,
    normalizeData: normalizeData,
    summarize: summarize
  };
});
