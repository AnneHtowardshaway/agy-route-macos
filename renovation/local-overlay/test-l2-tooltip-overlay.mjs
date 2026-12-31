import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { L2_MODEL_TOOLTIP_SENTINEL, transformL2TelemetryRenderer } from './patches/l2-model-tooltip.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const L2_RENDERER_PATH = path.join(
  REPO_ROOT,
  'current',
  'packages',
  'patch-layers',
  'l2-telemetry',
  'telemetry-renderer.js'
);
const L2_STORE_PATH = path.join(
  REPO_ROOT,
  'current',
  'packages',
  'patch-layers',
  'l2-telemetry',
  'telemetry-store.js'
);

function createFakeDom(winWidth = 1280, winHeight = 800) {
  class FakeClassList {
    constructor(el) {
      this.el = el;
    }
    _set() {
      return new Set(String(this.el.className || '').split(/\s+/).filter(Boolean));
    }
    add(...cls) {
      const s = this._set();
      cls.forEach((c) => c && s.add(c));
      this.el.className = Array.from(s).join(' ');
    }
    remove(...cls) {
      const s = this._set();
      cls.forEach((c) => s.delete(c));
      this.el.className = Array.from(s).join(' ');
    }
    toggle(c, force) {
      const s = this._set();
      const on = force === undefined ? !s.has(c) : Boolean(force);
      if (on) s.add(c);
      else s.delete(c);
      this.el.className = Array.from(s).join(' ');
      return on;
    }
    contains(c) {
      return this._set().has(c);
    }
  }

  class FakeNode {
    constructor(ownerDocument, tagName) {
      this.ownerDocument = ownerDocument;
      this.tagName = tagName ? tagName.toUpperCase() : '#text';
      this.nodeType = tagName ? 1 : 3;
      this.children = [];
      this.parentNode = null;
      this.attrs = new Map();
      this.listeners = new Map();
      this.style = {};
      this.dataset = {};
      this.className = '';
      this.classList = new FakeClassList(this);
      this.shadowRoot = null;
      this.scrollTop = 0;
      this.offsetWidth = 260;
      this.offsetHeight = 104;
      this._text = '';
      this._rect = { left: 160, top: 140, bottom: 180, right: 360, width: 200, height: 40 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body) return true;
        cur = cur.parentNode || cur.host || null;
      }
      return false;
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get lastChild() {
      return this.children[this.children.length - 1] || null;
    }
    get textContent() {
      if (this.nodeType === 3) return this._text;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(val) {
      this.children.forEach((c) => {
        c.parentNode = null;
      });
      this.children = [];
      const s = val === undefined || val === null ? '' : String(val);
      if (this.nodeType === 3) {
        this._text = s;
      } else if (s) {
        const tn = new FakeNode(this.ownerDocument, null);
        tn._text = s;
        tn.parentNode = this;
        this.children.push(tn);
      }
    }
    appendChild(child) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (child.parentNode) child.remove();
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    removeChild(child) {
      if (child && child.parentNode === this) child.remove();
      return child;
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    attachShadow() {
      const sr = new FakeNode(this.ownerDocument, '#shadow-root');
      sr.host = this;
      this.shadowRoot = sr;
      return sr;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatch(type, ev = {}) {
      const list = (this.listeners.get(type) || []).slice();
      list.forEach((fn) => fn(ev));
    }
    getBoundingClientRect() {
      return this._rect;
    }
    getClientRects() {
      return [this._rect];
    }
    closest() {
      return null;
    }
    querySelectorAll() {
      return [];
    }
    querySelector() {
      return null;
    }
  }

  function findAll(root, pred, out = []) {
    if (!root) return out;
    if (pred(root)) out.push(root);
    for (const c of root.children || []) findAll(c, pred, out);
    if (root.shadowRoot) findAll(root.shadowRoot, pred, out);
    return out;
  }

  const doc = {
    hidden: false,
    documentElement: null,
    body: null,
    _listeners: new Map(),
    createElement(tag) {
      return new FakeNode(doc, tag);
    },
    createElementNS(_ns, tag) {
      return new FakeNode(doc, tag);
    },
    createTextNode(text) {
      const n = new FakeNode(doc, null);
      n._text = String(text);
      return n;
    },
    addEventListener(type, fn) {
      if (!doc._listeners.has(type)) doc._listeners.set(type, []);
      doc._listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = doc._listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    querySelector(sel) {
      if (sel === '[data-testid="pane-titlebar-toolbar"]') return toolbar;
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };

  doc.documentElement = new FakeNode(doc, 'html');
  doc.body = new FakeNode(doc, 'body');
  doc.documentElement.appendChild(doc.body);

  const toolbar = new FakeNode(doc, 'div');
  toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  doc.body.appendChild(toolbar);

  const timers = new Map();
  let nextTimerId = 1;
  const win = {
    document: doc,
    innerWidth: winWidth,
    innerHeight: winHeight,
    location: { pathname: '/c/conv-1' },
    localStorage: { getItem: () => null, setItem: () => {} },
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    getComputedStyle: () => ({ backgroundColor: 'rgb(20, 20, 24)', webkitAppRegion: '' }),
    matchMedia: () => ({ matches: true }),
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame(fn) {
      fn();
      return 1;
    },
    cancelAnimationFrame() {},
    setTimeout(fn) {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    setInterval() {
      return 1;
    },
    clearInterval() {},
  };

  return {
    win,
    doc,
    findAll,
    flushTimers() {
      const pending = Array.from(timers.entries());
      timers.clear();
      pending.forEach(([, fn]) => fn());
    },
  };
}

function loadPatchedL2(win, doc) {
  const storeRaw = fs.readFileSync(L2_STORE_PATH, 'utf8');
  const rendererRaw = fs.readFileSync(L2_RENDERER_PATH, 'utf8');
  const transformed = transformL2TelemetryRenderer(rendererRaw);
  const patchedRenderer = transformed.changed ? transformed.code : rendererRaw;

  const sandbox = {
    window: win,
    document: doc,
    globalThis: null,
    console,
    setTimeout: win.setTimeout,
    clearTimeout: win.clearTimeout,
    setInterval: win.setInterval,
    clearInterval: win.clearInterval,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(storeRaw, sandbox, { filename: 'telemetry-store.js' });
  vm.runInContext(patchedRenderer, sandbox, { filename: 'telemetry-renderer.js' });
  return {
    StoreMod: sandbox.__AGY_L2_STORE__,
    RendererMod: sandbox.__AGY_L2_RENDERER__,
    patchedRenderer,
    transformed,
  };
}

test('L2 Tooltip Overlay 幂等性、语法编译门禁与零 innerHTML / eval 安全审计', () => {
  const backupPath = path.join(
    REPO_ROOT,
    'current',
    '.local-overlay-backup',
    'packages',
    'patch-layers',
    'l2-telemetry',
    'telemetry-renderer.js'
  );
  const rawBase = fs.existsSync(backupPath)
    ? fs.readFileSync(backupPath, 'utf8')
    : fs.readFileSync(L2_RENDERER_PATH, 'utf8');

  const first = transformL2TelemetryRenderer(rawBase);
  assert.equal(first.changed, true, '首次应用应成功变换 telemetry-renderer.js');
  assert.ok(first.code.includes(L2_MODEL_TOOLTIP_SENTINEL), '应写入自定义 Tooltip 哨兵');
  assert.ok(!/\.innerHTML\s*=/.test(first.code), '严禁出现 innerHTML 写入');
  assert.ok(!/\bnew\s+Function\b|\beval\s*\(/.test(first.code), '严禁出现 eval / new Function');
  new vm.Script(first.code, { filename: 'telemetry-renderer.js' });

  const second = transformL2TelemetryRenderer(first.code);
  assert.equal(second.changed, false, '二次应用必须严格幂等');
  assert.deepEqual(second.tags, ['already-present']);
});

test('请求明细模型列与 Hover 速览卡「最近一次」行悬停即显自定义 Tooltip 并覆盖一致/漂移/缺失/边界/清理场景', () => {
  const env = createFakeDom(1000, 500);
  const { StoreMod, RendererMod } = loadPatchedL2(env.win, env.doc);

  const store = StoreMod.createStore({ enabled: true, topbarSpeed: true, bottomBar: false });
  store.setActiveCascade('conv-1');

  // 1) 路由一致（含完整路由路径）
  store.addRecord({
    key: 'conv-1:3',
    cascadeId: 'conv-1',
    rootId: 'conv-1',
    index: 3,
    source: 'main',
    t: Date.now() - 1000,
    hasCreatedAt: true,
    timeEstimated: false,
    model: 'Gemini Neon',
    level: 'xhigh',
    requestedModel: 'gemini-4-neon-xhigh',
    responseModel: 'gemini-4-neon-xhigh',
    responseModelFull: 'publishers/google/models/gemini-4-neon-xhigh',
    actualModel: 'gemini-4-neon-xhigh',
    routeMismatch: false,
    routeMismatchReason: '',
    result: 'ok',
    resultLabel: '成功',
    resultSub: '',
    hasUsage: true,
    input: 100,
    cacheRead: 900,
    cacheWrite: 0,
    output: 300,
    response: 200,
    thinking: 100,
    prompt: 1000,
    tokens: 1300,
    cacheHit: 90,
    ttft: 1.2,
    streaming: 2.0,
    total: 3.2,
    short: false,
    e2e: 93.75,
    stream: 150,
    maxContext: 1000000,
    contextPct: 0.1,
  });

  // 2) 变体漂移（neon-s）
  store.addRecord({
    key: 'conv-1:2',
    cascadeId: 'conv-1',
    rootId: 'conv-1',
    index: 2,
    source: 'main',
    t: Date.now() - 5000,
    hasCreatedAt: true,
    timeEstimated: false,
    model: 'Gemini Neon',
    level: 'xhigh',
    requestedModel: 'gemini-4-neon-xhigh',
    responseModel: 'gemini-4-neon-s',
    responseModelFull: null,
    actualModel: 'gemini-4-neon-s',
    routeMismatch: true,
    routeMismatchReason: 'variant',
    result: 'ok',
    resultLabel: '成功',
    resultSub: '',
    hasUsage: true,
    input: 100,
    cacheRead: 800,
    cacheWrite: 0,
    output: 200,
    response: 150,
    thinking: 50,
    prompt: 900,
    tokens: 1100,
    cacheHit: 88.8,
    ttft: 1.85,
    streaming: 1.4,
    total: 3.25,
    short: false,
    e2e: 61.5,
    stream: 142.8,
    maxContext: 1000000,
    contextPct: 0.09,
  });

  // 3) 服务端未回传 responseModel
  store.addRecord({
    key: 'conv-1:1',
    cascadeId: 'conv-1',
    rootId: 'conv-1',
    index: 1,
    source: 'main',
    t: Date.now() - 9000,
    hasCreatedAt: true,
    timeEstimated: false,
    model: 'Claude Opus 4.6',
    level: 'high',
    requestedModel: 'claude-opus-4-6',
    responseModel: null,
    responseModelFull: null,
    actualModel: null,
    routeMismatch: false,
    routeMismatchReason: '',
    result: 'ok',
    resultLabel: '成功',
    resultSub: '',
    hasUsage: true,
    input: 50,
    cacheRead: 500,
    cacheWrite: 0,
    output: 120,
    response: 120,
    thinking: 0,
    prompt: 550,
    tokens: 670,
    cacheHit: 90.9,
    ttft: 1.5,
    streaming: 1.5,
    total: 3.0,
    short: false,
    e2e: 40,
    stream: 80,
    maxContext: 200000,
    contextPct: 0.27,
  });

  const renderer = RendererMod.createRenderer({
    store,
    win: env.win,
    doc: env.doc,
    normalizeBarItems: StoreMod.normalizeBarItems,
    normalizeBarAlign: StoreMod.normalizeBarAlign,
  });
  renderer.start();

  // 打开「请求明细」大浮窗
  renderer.openDetail();
  const modelCells = env.findAll(env.doc.body, (n) => n.classList && n.classList.contains('mcell-tip'));
  assert.equal(modelCells.length, 3, '3 条请求记录的模型列均应绑定自定义 Tooltip');
  assert.equal(modelCells[0].title, undefined, '绑定自定义 Tooltip 后不应保留重复原生 title');

  // 场景 A：悬停「路由一致」行
  modelCells[0]._rect = { left: 200, top: 150, bottom: 190, right: 400, width: 200, height: 40 };
  modelCells[0].dispatch('mouseenter');
  let tips = env.findAll(env.doc.body, (n) => n.getAttribute && n.getAttribute('data-agy-l2-mtip') === '1');
  assert.equal(tips.length, 1, '移入模型列应立即显示自定义 Tooltip');
  assert.ok(tips[0].classList.contains('show'));
  assert.ok(tips[0].textContent.includes('路由一致'));
  assert.ok(tips[0].textContent.includes('gemini-4-neon-xhigh'));
  assert.ok(tips[0].textContent.includes('publishers/google/models/gemini-4-neon-xhigh'));
  assert.equal(tips[0].style.top, '198px', '空间充足时优先展现在锚点下方');

  // 场景 B：悬停「变体漂移」行 + 靠近底边/右边自动翻转夹紧
  modelCells[1]._rect = { left: 900, top: 430, bottom: 470, right: 1080, width: 180, height: 40 };
  modelCells[1].dispatch('mouseenter');
  tips = env.findAll(env.doc.body, (n) => n.getAttribute && n.getAttribute('data-agy-l2-mtip') === '1');
  assert.equal(tips.length, 1);
  assert.ok(tips[0].textContent.includes('路由漂移 · 变体分流'));
  assert.ok(tips[0].textContent.includes('gemini-4-neon-s'));
  assert.ok(parseInt(tips[0].style.top, 10) < 430, '底边空间不足时应自动向上翻转');
  assert.ok(parseInt(tips[0].style.left, 10) <= 1000 - 260 - 10, '右边溢出时应夹紧在视口内');

  // 场景 C：悬停「未回传 responseModel」行
  modelCells[2].dispatch('mouseenter');
  tips = env.findAll(env.doc.body, (n) => n.getAttribute && n.getAttribute('data-agy-l2-mtip') === '1');
  assert.equal(tips.length, 1);
  assert.ok(tips[0].textContent.includes('未回传实际路由'));
  assert.ok(tips[0].textContent.includes('服务端未回传 (responseModel 为空)'));

  // 场景 D：滚动列表应立即清理 Tooltip
  const rowsEl = env.findAll(env.doc.body, (n) => n.className === 'rows')[0];
  assert.ok(rowsEl, '应找到明细列表容器');
  rowsEl.dispatch('scroll');
  tips = env.findAll(env.doc.body, (n) => n.getAttribute && n.getAttribute('data-agy-l2-mtip') === '1');
  assert.equal(tips.length, 0, '滚动列表时应自动隐藏 Tooltip');

  // 场景 E：关闭大浮窗后，悬停顶栏胶囊弹出 Hover 速览卡，悬停「最近一次」行也应触发自定义 Tooltip（即使路由一致）
  renderer.closeDetail();
  const capBtn = env.findAll(env.doc.body, (n) => n.className && n.className.startsWith('cap'))[0];
  assert.ok(capBtn, '应找到顶栏速度胶囊');
  capBtn.dispatch('mouseenter');
  env.flushTimers();
  const lastRow = env.findAll(env.doc.body, (n) => n.classList && n.classList.contains('last'))[0];
  assert.ok(lastRow, 'Hover 速览卡应渲染「最近一次」行');
  lastRow.dispatch('mouseenter');
  tips = env.findAll(env.doc.body, (n) => n.getAttribute && n.getAttribute('data-agy-l2-mtip') === '1');
  assert.equal(tips.length, 1, 'Hover 速览卡「最近一次」行在路由一致时也应弹出自定义 Tooltip');
  assert.ok(tips[0].textContent.includes('gemini-4-neon-xhigh'));

  // 离开后应清理
  lastRow.dispatch('mouseleave');
  tips = env.findAll(env.doc.body, (n) => n.getAttribute && n.getAttribute('data-agy-l2-mtip') === '1');
  assert.equal(tips.length, 0, '鼠标移出后应自动清理 Tooltip');

  renderer.stop();
});
