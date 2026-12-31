import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  parseQuotaResetMs,
  classifyQuotaWindow,
  normalizeQuotaSummaryPayload,
  extractReduxQuotaSummary,
  summarizeAccountQuota,
  formatResetCountdown,
  formatInlineQuotaReset,
  resolveCurrentAccount,
  quotaGroupMeta,
  formatRelativeTime,
  accountInitials,
  accountBucketStatus,
} from '../assets/native_ui/account-helpers.mjs';
import { timestampToMs } from '../assets/native_ui/dashboard.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

test('timestampToMs & parseQuotaResetMs parse ISO-8601, epoch sec/ms, and protobuf timestamps', () => {
  const iso = '2026-12-31T20:32:00Z';
  const expected = Date.parse(iso);
  assert.equal(timestampToMs(iso), expected);
  assert.equal(parseQuotaResetMs(iso), expected);

  const sec = Math.floor(expected / 1000);
  assert.equal(timestampToMs(sec), sec * 1000);
  assert.equal(parseQuotaResetMs(sec), sec * 1000);
  assert.equal(parseQuotaResetMs(String(sec)), sec * 1000);

  assert.equal(timestampToMs(expected), expected);
  assert.equal(parseQuotaResetMs({ seconds: sec, nanos: 250_000_000 }), sec * 1000 + 250);
  assert.equal(timestampToMs(0), 0);
  assert.equal(parseQuotaResetMs(''), null);
});

test('classifyQuotaWindow recognizes 5h and weekly/7d variants', () => {
  assert.equal(classifyQuotaWindow({ windowName: 'five_hours' }), '5h');
  assert.equal(classifyQuotaWindow({ windowName: '5h' }), '5h');
  assert.equal(classifyQuotaWindow({ windowName: '7d' }), 'weekly');
  assert.equal(classifyQuotaWindow({ windowName: 'seven_days' }), 'weekly');
  assert.equal(classifyQuotaWindow({ window: 'weekly' }), 'weekly');
  assert.equal(classifyQuotaWindow({ bucketId: 'gemini_weekly_v2' }), 'weekly');
  assert.equal(classifyQuotaWindow({ displayName: '每周限额' }), 'weekly');
  assert.equal(classifyQuotaWindow({ displayName: '5 小时限额' }), '5h');
});

test('normalizeQuotaSummaryPayload parses Antigravity ConnectRPC response & dedups labeled buckets', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  const raw = {
    groups: [
      {
        displayName: 'Gemini Models',
        buckets: [
          {
            bucketId: 'gemini_5h_raw',
            windowName: 'five_hours',
            remaining: { case: 'remainingFraction', value: 0.91 },
            resetTime: '2026-12-31T16:38:00Z',
          },
          {
            bucketId: 'gemini_5h_labeled',
            displayName: '5 小时限额',
            windowName: '5h',
            remainingFraction: 0.79,
            resetTime: '2026-12-31T16:38:00Z',
          },
          {
            bucketId: 'gemini_weekly',
            displayName: '每周限额',
            windowName: '7d',
            remainingFraction: 0.18,
            resetTime: '2027-01-01T08:32:00Z',
          },
          {
            bucketId: 'gemini_disabled',
            disabled: true,
            windowName: '5h',
            remainingFraction: 0.01,
          },
        ],
      },
      {
        groupKey: 'Claude and GPT models',
        buckets: [
          {
            id: '3p_7d',
            window: 'weekly',
            remainingFraction: 0.5,
            resetTime: '2027-01-01T08:49:00Z',
          },
          {
            id: '3p_5h',
            remainingFraction: 1.0,
          },
        ],
      },
    ],
  };

  const norm = normalizeQuotaSummaryPayload(raw);
  assert.ok(norm);
  assert.equal(norm.stale, false);
  assert.equal(norm.groups.length, 2);

  const [gemini, claude] = norm.groups;
  assert.equal(gemini.displayName, 'Gemini Models');
  assert.equal(gemini.buckets.length, 2);
  // Labeled 5h bucket wins dedup over unlabeled
  assert.equal(gemini.buckets[0].window, '5h');
  assert.equal(gemini.buckets[0].remainingFraction, 0.79);
  assert.equal(gemini.buckets[0].resetTimeMs, Date.parse('2026-12-31T16:38:00Z'));
  assert.equal(gemini.buckets[1].window, 'weekly');
  assert.equal(gemini.buckets[1].remainingFraction, 0.18);
  assert.equal(gemini.buckets[1].resetTimeMs, Date.parse('2027-01-01T08:32:00Z'));

  assert.equal(claude.displayName, 'Claude and GPT models');
  assert.equal(claude.buckets.length, 2);
  assert.equal(claude.buckets[0].window, '5h');
  assert.equal(claude.buckets[0].remainingFraction, 1.0);
  assert.equal(claude.buckets[1].window, 'weekly');
  assert.equal(claude.buckets[1].remainingFraction, 0.5);

  const summary = summarizeAccountQuota({ groups: norm.groups }, now, { isActive: true });
  assert.equal(summary.groups.length, 2);
  assert.equal(summary.groups[0].key, 'gemini');
  assert.equal(summary.groups[1].key, 'claude');
  assert.equal(formatResetCountdown(gemini.buckets[0].resetTimeMs, now, 'zh-CN'), '4 小时 38 分钟后重置');
  assert.equal(formatResetCountdown(gemini.buckets[1].resetTimeMs, now, 'zh-CN'), '20 小时 32 分钟后重置');
});

test('normalizeQuotaSummaryPayload unwraps ClaimBankedQuotaReset & flat buckets fallback', () => {
  const claimed = normalizeQuotaSummaryPayload({
    quotaSummary: {
      buckets: [
        { bucketId: 'gemini_5h', remainingFraction: 1.0 },
        { bucketId: 'claude_weekly', remainingFraction: 0.65, resetTime: '2027-01-02T00:00:00Z' },
      ],
    },
  });
  assert.ok(claimed);
  assert.equal(claimed.groups.length, 2);
  assert.equal(claimed.groups[0].displayName, 'Gemini');
  assert.equal(claimed.groups[1].displayName, 'Claude / GPT');
  assert.equal(claimed.groups[1].buckets[0].window, 'weekly');
});

test('extractReduxQuotaSummary skips scope:* queries, prefers all, and flags readFailed stale fallback', () => {
  const state = {
    modelQuotaApi: {
      queries: {
        'scope:conv-1': {
          status: 'fulfilled',
          fulfilledTimeStamp: 999999,
          data: { groups: [{ displayName: 'Gemini', buckets: [{ bucketId: 'g5', remainingFraction: 0.1 }] }] },
        },
        all: {
          status: 'fulfilled',
          fulfilledTimeStamp: 500000,
          data: {
            groups: [
              { displayName: 'Gemini Models', buckets: [{ bucketId: 'g5', remainingFraction: 0.79 }] },
            ],
          },
        },
        other: {
          status: 'fulfilled',
          fulfilledTimeStamp: 600000,
          data: {
            groups: [
              { displayName: 'Gemini Models', buckets: [{ bucketId: 'g5', remainingFraction: 0.5 }] },
            ],
          },
        },
      },
    },
  };
  const extracted = extractReduxQuotaSummary(state);
  assert.ok(extracted);
  assert.equal(extracted.source, 'redux:all');
  assert.equal(extracted.stale, false);
  assert.equal(extracted.response.groups[0].buckets[0].remainingFraction, 0.79);

  const staleOnly = extractReduxQuotaSummary({
    modelQuotaApi: {
      queries: {
        all: {
          status: 'fulfilled',
          fulfilledTimeStamp: 500000,
          data: {
            readFailed: true,
            groups: [{ displayName: 'Gemini', buckets: [{ bucketId: 'g5', remainingFraction: 0.4 }] }],
          },
        },
      },
    },
  });
  assert.ok(staleOnly);
  assert.equal(staleOnly.stale, true);
});

test('native-client.js is strictly passive: ZERO proactive fetch/RPC calls, passive observation + clean dispose', async () => {
  const clientSrc = fs.readFileSync(path.join(repoRoot, 'assets/native_ui/native-client.js'), 'utf8');
  const fetchCalls = [];
  const storeSubscribers = new Set();
  let reduxState = {
    userStatus: { email: 'user@example.com' },
    authState: { state: 'signedIn', context: { authSuccessCount: 1 } },
    modelQuotaApi: {
      queries: {
        all: {
          status: 'fulfilled',
          fulfilledTimeStamp: 1000,
          data: {
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [{ bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.8 }],
              },
            ],
          },
        },
      },
    },
  };
  const mockStore = {
    getState: () => reduxState,
    dispatch: () => {},
    subscribe: fn => {
      storeSubscribers.add(fn);
      return () => storeSubscribers.delete(fn);
    },
  };
  const rootFiber = {
    tag: 10,
    memoizedProps: { value: { store: mockStore } },
    return: null,
    child: null,
    sibling: null,
  };
  const mockRootEl = { __reactFiber$test: rootFiber };
  const origFetch = async (url, init = {}) => {
    fetchCalls.push({ url: String(url), init });
    return {
      ok: true,
      status: 200,
      clone() {
        return {
          json: async () => ({
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [
                  { bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.79, resetTime: '2026-12-31T16:38:00Z' },
                  { bucketId: 'g_7d', windowName: '7d', remainingFraction: 0.18, resetTime: '2027-01-01T08:32:00Z' },
                ],
              },
            ],
          }),
        };
      },
      json: async () => ({ groups: [] }),
    };
  };

  const sandbox = {
    console,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: origFetch,
    location: { origin: 'https://127.0.0.1:43210', href: 'https://127.0.0.1:43210/', pathname: '/' },
    __agyAccounts: {
      parseQuotaResetMs,
      classifyQuotaWindow,
      normalizeQuotaSummaryPayload,
      extractReduxQuotaSummary,
    },
    __agyNativeBindings: { names: {} },
    document: {
      cookie: '',
      title: 'Antigravity',
      body: { firstElementChild: mockRootEl },
      getElementById: id => (id === 'root' ? mockRootEl : null),
      querySelector: () => mockRootEl,
      querySelectorAll: () => [],
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  vm.runInNewContext(clientSrc, sandbox, { filename: 'native-client.js' });
  const adapter = sandbox.__agyNativeAdapter;
  assert.ok(adapter);

  // 1. retrieveUserQuotaSummary is strictly passive read-only: ZERO fetch calls!
  const passiveRead = await adapter.retrieveUserQuotaSummary({ forceRefresh: true });
  assert.equal(fetchCalls.length, 0, 'native-client must NEVER issue proactive fetch calls');
  assert.equal(passiveRead.source, 'redux:all');
  assert.equal(passiveRead.response.groups[0].buckets[0].remainingFraction, 0.8);

  // 2. subscribeQuota emits initial Redux snapshot and reacts to live Redux updates + passive fetch observation + auth switch
  const events = [];
  const unsub = adapter.subscribeQuota(ev => events.push(ev));
  assert.equal(fetchCalls.length, 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'quota');
  assert.equal(events[0].response.groups[0].buckets[0].remainingFraction, 0.8);

  // Simulate Antigravity's OWN loopback fetch response being passively observed
  await sandbox.fetch('https://127.0.0.1:43210/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary', { method: 'POST' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(events.length, 2);
  assert.equal(events[1].source, 'fetch-tap');
  assert.equal(events[1].response.groups[0].buckets[0].remainingFraction, 0.79);

  reduxState = {
    ...reduxState,
    modelQuotaApi: {
      queries: {
        all: {
          status: 'fulfilled',
          fulfilledTimeStamp: Date.now() + 5000,
          data: {
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [{ bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.74 }],
              },
            ],
          },
        },
      },
    },
  };
  for (const fn of storeSubscribers) fn();
  assert.equal(events.length, 3);
  assert.equal(events[2].response.groups[0].buckets[0].remainingFraction, 0.74);

  // Auth switch emits auth-reset
  reduxState = {
    ...reduxState,
    authState: { state: 'signedIn', context: { authSuccessCount: 2 } },
    userStatus: { email: 'second@example.com' },
  };
  for (const fn of storeSubscribers) fn();
  assert.ok(events.some(e => e.kind === 'auth-reset'));

  // 3. dispose restores original fetch cleanly
  assert.notEqual(sandbox.fetch, origFetch);
  unsub();
  adapter.dispose();
  assert.equal(sandbox.fetch, origFetch);
});

test('native-client.js passively subscribes to __AGY_RPC_BUS__ without wrapping fetch or calling active triggers', async () => {
  const clientSrc = fs.readFileSync(path.join(repoRoot, 'assets/native_ui/native-client.js'), 'utf8');
  let busSubscriber = null;
  let forbiddenTriggerCalled = false;
  const origFetch = async () => {
    throw new Error('fetch must never be called by native-client');
  };
  const sandbox = {
    console,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: origFetch,
    location: { origin: 'https://127.0.0.1:43210', href: 'https://127.0.0.1:43210/', pathname: '/' },
    __AGY_RPC_BUS__: {
      getHostHandles: () => ({
        triggerQuotaSummary: async () => {
          forbiddenTriggerCalled = true;
          throw new Error('proactive trigger must NEVER be called');
        },
      }),
      subscribeQuotaSummary: cb => {
        busSubscriber = cb;
        return () => {
          busSubscriber = null;
        };
      },
      subscribeRedux: () => () => {},
    },
    __agyAccounts: {
      parseQuotaResetMs,
      classifyQuotaWindow,
      normalizeQuotaSummaryPayload,
      extractReduxQuotaSummary,
    },
    __agyNativeBindings: { names: {} },
    document: {
      cookie: '',
      title: 'Antigravity',
      body: { firstElementChild: null },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  vm.runInNewContext(clientSrc, sandbox, { filename: 'native-client.js' });
  const adapter = sandbox.__agyNativeAdapter;
  const events = [];
  const unsub = adapter.subscribeQuota(ev => events.push(ev));

  assert.equal(sandbox.fetch, origFetch);
  assert.equal(typeof busSubscriber, 'function');

  busSubscriber({
    groups: [
      {
        displayName: 'Claude and GPT models',
        buckets: [{ bucketId: 'c_7d', windowName: '7d', remainingFraction: 0.5 }],
      },
    ],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].source, 'rpc-bus');
  assert.equal(events[0].response.groups[0].buckets[0].window, 'weekly');

  const res = await adapter.retrieveUserQuotaSummary({ forceRefresh: true });
  assert.equal(forbiddenTriggerCalled, false, 'must NEVER call proactive bus trigger');
  assert.equal(res.source, 'rpc-bus');
  assert.equal(res.response.groups[0].buckets[0].remainingFraction, 0.5);

  unsub();
  adapter.dispose();
  assert.equal(busSubscriber, null);
});

test('native-client.js subscribeQuota retries binding when Redux store mounts asynchronously after cold boot', async () => {
  const clientSrc = fs.readFileSync(path.join(repoRoot, 'assets/native_ui/native-client.js'), 'utf8');
  const storeSubscribers = new Set();
  let reduxState = {
    userStatus: { email: 'delayed@example.com' },
    authState: { state: 'signedIn', context: { authSuccessCount: 1 } },
    modelQuotaApi: {
      queries: {
        all: {
          status: 'fulfilled',
          fulfilledTimeStamp: 3000,
          data: {
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [{ bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.79 }],
              },
            ],
          },
        },
      },
    },
  };
  const mockStore = {
    getState: () => reduxState,
    dispatch: () => {},
    subscribe: fn => {
      storeSubscribers.add(fn);
      return () => storeSubscribers.delete(fn);
    },
  };
  let rootEl = null; // Starts unmounted (cold-start NewDocument injection)
  const timers = [];
  const fakeSetTimeout = (fn, ms) => {
    const entry = { fn, ms, cleared: false };
    timers.push(entry);
    return entry;
  };
  const fakeClearTimeout = entry => {
    if (entry) entry.cleared = true;
  };
  const origFetch = async () => ({ ok: false, status: 503 });

  const sandbox = {
    console,
    URL,
    AbortController,
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    fetch: origFetch,
    location: { origin: 'https://127.0.0.1:43210', href: 'https://127.0.0.1:43210/', pathname: '/' },
    __agyAccounts: {
      parseQuotaResetMs,
      classifyQuotaWindow,
      normalizeQuotaSummaryPayload,
      extractReduxQuotaSummary,
    },
    __agyNativeBindings: { names: {} },
    document: {
      cookie: '',
      title: 'Antigravity',
      body: { get firstElementChild() { return rootEl; } },
      getElementById: id => (id === 'root' ? rootEl : null),
      querySelector: () => rootEl,
      querySelectorAll: () => [],
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  vm.runInNewContext(clientSrc, sandbox, { filename: 'native-client.js' });
  const adapter = sandbox.__agyNativeAdapter;
  const events = [];
  const unsub = adapter.subscribeQuota(ev => events.push(ev));

  // Initially unmounted -> 0 events, 1 retry timer scheduled
  assert.equal(events.length, 0);
  assert.equal(timers.length, 1);

  // Mount React root with Redux store before retry fires
  rootEl = {
    __reactFiber$delayed: {
      tag: 10,
      memoizedProps: { value: { store: mockStore } },
      return: null,
      child: null,
      sibling: null,
    },
  };
  timers[0].fn();

  // Retry succeeded -> bound to store & emitted initial snapshot immediately
  assert.equal(events.length, 1);
  assert.equal(events[0].response.groups[0].buckets[0].remainingFraction, 0.79);
  assert.equal(storeSubscribers.size, 1);

  // Subsequent Redux update triggers callback
  reduxState = {
    ...reduxState,
    modelQuotaApi: {
      queries: {
        all: {
          status: 'fulfilled',
          fulfilledTimeStamp: 4000,
          data: {
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [{ bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.71 }],
              },
            ],
          },
        },
      },
    },
  };
  for (const fn of storeSubscribers) fn();
  assert.equal(events.length, 2);
  assert.equal(events[1].response.groups[0].buckets[0].remainingFraction, 0.71);

  unsub();
  assert.equal(storeSubscribers.size, 0);
  adapter.dispose();
  assert.equal(sandbox.fetch, origFetch);
});

test('formatInlineQuotaReset formats zh-CN, zh-TW, EN, compact, and reset states cleanly', () => {
  const now = Date.parse('2026-12-31T12:00:00Z');
  const h4m38 = now + (4 * 60 + 38) * 60_000;
  const h20m32 = now + (20 * 60 + 32) * 60_000;
  const d1h2 = now + (26 * 60) * 60_000;

  assert.equal(formatInlineQuotaReset(h4m38, now, 'zh-CN'), '4小时38分');
  assert.equal(formatInlineQuotaReset(h20m32, now, 'zh-CN'), '20小时32分');
  assert.equal(formatInlineQuotaReset(d1h2, now, 'zh-CN'), '1天2小时');
  assert.equal(formatInlineQuotaReset(h4m38, now, 'zh-CN', { compact: true }), '4时38分');
  assert.equal(formatInlineQuotaReset(h20m32, now, 'zh-TW'), '20小時32分');
  assert.equal(formatInlineQuotaReset(h4m38, now, 'en'), '4h 38m');
  assert.equal(formatInlineQuotaReset(h4m38, now, 'en', { compact: true }), '4h38m');
  assert.equal(formatInlineQuotaReset(d1h2, now, 'en', { compact: true }), '1d2h');
  assert.equal(formatInlineQuotaReset(null, now, 'zh-CN', { isReset: true }), '已重置');
  assert.equal(formatInlineQuotaReset(now - 1000, now, 'zh-CN', { showResetWhenPast: true }), '已重置');
  assert.equal(formatInlineQuotaReset(now - 1000, now, 'en', { showResetWhenPast: true }), 'Reset');
  assert.equal(formatInlineQuotaReset(now - 1000, now, 'zh-CN'), '');
});

test('OverviewQuota and AccountSwitcher render inline 5H, weekly, reset times, and refresh controls', async () => {
  const panelsSrc = fs.readFileSync(path.join(repoRoot, 'assets/native_ui/native-panels.js'), 'utf8');
  const now = Date.now();
  const h4m38 = now + (4 * 60 + 38) * 60_000;
  const h20m32 = now + (20 * 60 + 32) * 60_000;
  const h20m49 = now + (20 * 60 + 49) * 60_000;

  const liveGroups = [
    {
      displayName: 'Gemini Models',
      buckets: [
        { bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.79, resetTime: new Date(h4m38).toISOString() },
        { bucketId: 'g_7d', windowName: '7d', remainingFraction: 0.18, resetTime: new Date(h20m32).toISOString() },
      ],
    },
    {
      displayName: 'Claude and GPT models',
      buckets: [
        { bucketId: 'c_7d', windowName: 'weekly', remainingFraction: 0.5, resetTime: new Date(h20m49).toISOString() },
        { bucketId: 'c_5h', windowName: 'five_hours', remainingFraction: 1.0 },
      ],
    },
  ];

  // Minimal React mock capturing VDOM nodes for inspection
  const ReactMock = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => ({
      type,
      props: { ...(props || {}), children: children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false) },
    }),
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useRef: init => ({ current: init }),
    useSyncExternalStore: (_sub, snap) => snap(),
  };
  const noopEl = { dataset: {}, style: {}, remove() {} };
  const sandbox = {
    console,
    Date,
    Math,
    Intl,
    React: ReactMock,
    Uy: () => null,
    UP: () => null,
    VP: () => null,
    dq: () => null,
    HC: () => null,
    IC: () => null,
    JC: () => null,
    KC: () => null,
    GC: () => null,
    Sy: () => null,
    k0: () => null,
    location: { pathname: '/' },
    document: {
      createElement: () => ({ ...noopEl }),
      head: { append: () => {}, appendChild: () => {} },
    },
    __agyDashboard: { timestampToMs },
    __agyAccounts: {
      parseQuotaResetMs,
      classifyQuotaWindow,
      normalizeQuotaSummaryPayload,
      extractReduxQuotaSummary,
      summarizeAccountQuota,
      formatResetCountdown,
      formatInlineQuotaReset,
      resolveCurrentAccount,
      quotaGroupMeta,
      formatRelativeTime,
      accountInitials,
      accountBucketStatus,
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  vm.runInNewContext(panelsSrc, sandbox, { filename: 'native-panels.js' });

  let refreshCalledWith = null;
  let currentWindowPref = '5h';
  const env = {
    t: s => s,
    subscribe: () => () => {},
    revision: () => 1,
    options: () => ({
      enabled: true,
      multiAccount: true,
      overviewQuota: true,
      accountSwitcher: true,
      accountQuotaWindow: currentWindowPref,
      language: 'zh-CN',
    }),
    account: () => ({ groups: liveGroups }),
    accountFetchedAt: () => now - 5000,
    capabilities: () => ({ email: 'pro@example.com' }),
    accounts: () => ({
      agSwitchManaged: true,
      activeId: 'a1',
      accounts: [
        {
          id: 'a1',
          email: 'pro@example.com',
          name: 'Pro User',
          tier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
          healthy: true,
          groups: liveGroups,
          syncedAtMs: now - 5000,
        },
      ],
    }),
    refreshAccountQuotas: async id => {
      refreshCalledWith = id;
      return { ok: true };
    },
  };

  const panels = sandbox.__agyPanels(env);

  const collectNodes = (node, out = []) => {
    if (!node || typeof node !== 'object') return out;
    out.push(node);
    for (const child of node.props?.children || []) collectNodes(child, out);
    return out;
  };
  const nodeText = node => {
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (!node || typeof node !== 'object') return '';
    return (node.props?.children || []).map(nodeText).join('');
  };

  // 1. OverviewQuota renders BOTH 5H and 周额 inline with reset times + working refresh button
  const ovTree = panels.OverviewQuota();
  const ovNodes = collectNodes(ovTree);
  const byTestId = (nodes, id) => nodes.find(n => n.props?.['data-testid'] === id);

  assert.ok(byTestId(ovNodes, 'agy-overview-quota-bucket-0-5h'));
  assert.ok(byTestId(ovNodes, 'agy-overview-quota-bucket-0-weekly'));
  assert.equal(nodeText(byTestId(ovNodes, 'agy-overview-quota-bucket-0-5h-pct')), '79%');
  assert.equal(nodeText(byTestId(ovNodes, 'agy-overview-quota-bucket-0-5h-reset')), '4小时38分');
  assert.equal(nodeText(byTestId(ovNodes, 'agy-overview-quota-bucket-0-weekly-pct')), '18%');
  assert.equal(nodeText(byTestId(ovNodes, 'agy-overview-quota-bucket-0-weekly-reset')), '20小时32分');
  assert.equal(nodeText(byTestId(ovNodes, 'agy-overview-quota-bucket-1-5h-pct')), '100%');
  assert.equal(nodeText(byTestId(ovNodes, 'agy-overview-quota-bucket-1-weekly-pct')), '50%');
  assert.equal(nodeText(byTestId(ovNodes, 'agy-overview-quota-bucket-1-weekly-reset')), '20小时49分');

  const ovRefreshBtn = byTestId(ovNodes, 'agy-overview-quota-refresh');
  assert.ok(ovRefreshBtn);
  await ovRefreshBtn.props.onClick({ stopPropagation() {} });
  assert.equal(refreshCalledWith, '');

  // 2. AccountSwitcher shows BOTH 5H & 周额 + inline reset times simultaneously, and respects window focus ordering
  const swTree5h = panels.AccountSwitcher();
  const swNodes5h = collectNodes(swTree5h);
  const gem5h = byTestId(swNodes5h, 'agy-account-quota-bucket-a1-gemini-5h');
  const gemW = byTestId(swNodes5h, 'agy-account-quota-bucket-a1-gemini-weekly');
  assert.ok(gem5h && gemW, 'both 5H and weekly buckets must render inline in AccountSwitcher');
  assert.equal(gem5h.props['data-focus'], 'true');
  assert.equal(gemW.props['data-focus'], undefined);
  assert.equal(nodeText(byTestId(swNodes5h, 'agy-account-quota-reset-a1-gemini-5h')), '4时38分');
  assert.equal(nodeText(byTestId(swNodes5h, 'agy-account-quota-reset-a1-gemini-weekly')), '20时32分');

  // Switch preferred tab to 'weekly': weekly moves first & gets data-focus, 5H still visible
  currentWindowPref = 'weekly';
  const swTreeW = panels.AccountSwitcher();
  const swNodesW = collectNodes(swTreeW);
  const gemGroupW = byTestId(swNodesW, 'agy-account-quota-group-a1-gemini');
  const orderedBucketIds = collectNodes(gemGroupW)
    .filter(n => n.props?.['data-window'])
    .map(n => n.props['data-window']);
  assert.deepEqual(orderedBucketIds, ['weekly', '5h']);
  assert.equal(byTestId(swNodesW, 'agy-account-quota-bucket-a1-gemini-weekly').props['data-focus'], 'true');
  assert.ok(byTestId(swNodesW, 'agy-account-quota-bucket-a1-gemini-5h'));

  // 3. Timestamp arbitration: when agy-route refreshes quota with a newer syncedAtMs,
  // AccountSwitcher & OverviewQuota echo agy-route's fresher values instead of being overwritten by older local liveGroups!
  const fresherHostGroups = [
    {
      displayName: 'Gemini Models',
      buckets: [
        { bucketId: 'g_5h', window: '5h', remainingFraction: 0.92, resetTimeMs: h4m38 },
        { bucketId: 'g_7d', window: 'weekly', remainingFraction: 0.44, resetTimeMs: h20m32 },
      ],
    },
  ];
  const hostSyncedNewer = now + 10_000;
  const envEcho = {
    ...env,
    account: () => ({ groups: fresherHostGroups }),
    accountFetchedAt: () => hostSyncedNewer,
    accountSource: () => 'agy-route',
    accounts: () => ({
      agSwitchManaged: true,
      activeId: 'a1',
      accounts: [
        {
          id: 'a1',
          email: 'pro@example.com',
          name: 'Pro User',
          tier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
          healthy: true,
          groups: fresherHostGroups,
          syncedAtMs: hostSyncedNewer,
        },
      ],
    }),
  };
  const panelsEcho = sandbox.__agyPanels(envEcho);
  const ovEchoNodes = collectNodes(panelsEcho.OverviewQuota());
  assert.equal(nodeText(byTestId(ovEchoNodes, 'agy-overview-quota-bucket-0-5h-pct')), '92%');
  assert.equal(nodeText(byTestId(ovEchoNodes, 'agy-overview-quota-bucket-0-weekly-pct')), '44%');

  // Even if env.account() still returned OLDER local liveGroups with an older fetchedAt,
  // AccountSwitcher's fuseActiveAccount timestamp guard keeps agy-route's fresher syncedAtMs!
  const envStaleLocal = {
    ...envEcho,
    account: () => ({ groups: liveGroups }), // older 79% / 18%
    accountFetchedAt: () => now - 5000,       // older than hostSyncedNewer
    accountSource: () => 'local',
  };
  const panelsStaleLocal = sandbox.__agyPanels(envStaleLocal);
  const swEchoNodes = collectNodes(panelsStaleLocal.AccountSwitcher());
  assert.equal(
    nodeText(byTestId(swEchoNodes, 'agy-account-quota-bucket-a1-gemini-5h')).includes('92%'),
    true,
    'fresher agy-route 92% must not be clobbered by older passive local 79%'
  );
  const srcNode = byTestId(swEchoNodes, 'agy-account-quota-source-a1');
  assert.equal(srcNode?.props?.['data-source'], 'agy-route');
  assert.ok(nodeText(srcNode).includes('agy-route 同步'));

  panelsEcho.dispose();
  panelsStaleLocal.dispose();
  panels.dispose();
});

test('injected native_ui sources contain ZERO proactive quota refresh endpoints or RPC triggers', () => {
  const uiSrc = fs.readFileSync(path.join(repoRoot, 'assets/native_ui/native-ui.js'), 'utf8');
  const clientSrc = fs.readFileSync(path.join(repoRoot, 'assets/native_ui/native-client.js'), 'utf8');
  const panelsSrc = fs.readFileSync(path.join(repoRoot, 'assets/native_ui/native-panels.js'), 'utf8');
  const combined = `${uiSrc}\n${clientSrc}\n${panelsSrc}`;

  assert.equal(combined.includes('exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary'), false);
  assert.equal(combined.includes('triggerQuotaSummary'), false);
  assert.equal(combined.includes('accounts.refreshLocalQuotas'), false);
  assert.equal(uiSrc.includes('__agyPowertoolsNotifyAccountsUpdated'), true);
});

test('BUG-P1-23 regression: stale or untimestamped Redux ticks NEVER revert fresher passive RPC quota (56->30->56)', async () => {
  const clientSrc = fs.readFileSync(path.join(repoRoot, 'assets/native_ui/native-client.js'), 'utf8');
  let busQuotaCb = null;
  let busReduxCb = null;
  const tOld = Date.now() - 20 * 60_000;
  const tFresh = Date.now();
  // Redux holds STALE 56% / 63% (including an untimestamped userStatus fallback case)
  let reduxState = {
    userStatus: {
      email: 'user@example.com',
      quotaSummary: {
        groups: [
          {
            displayName: 'Gemini Models',
            buckets: [
              { bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.56 },
              { bucketId: 'g_7d', windowName: '7d', remainingFraction: 0.63 },
            ],
          },
        ],
      },
    },
    authState: { state: 'signedIn', context: { authSuccessCount: 1 } },
    modelQuotaApi: {
      queries: {
        all: {
          status: 'fulfilled',
          fulfilledTimeStamp: tOld,
          data: {
            groups: [
              {
                displayName: 'Gemini Models',
                buckets: [
                  { bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.56 },
                  { bucketId: 'g_7d', windowName: '7d', remainingFraction: 0.63 },
                ],
              },
            ],
          },
        },
      },
    },
  };
  const mockStore = {
    getState: () => reduxState,
    dispatch: () => {},
    subscribe: () => () => {},
  };
  const mockRootEl = {
    __reactFiber$test: {
      tag: 10,
      memoizedProps: { value: { store: mockStore } },
      return: null,
      child: null,
      sibling: null,
    },
  };
  const sandbox = {
    console,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async () => { throw new Error('no fetch'); },
    location: { origin: 'https://127.0.0.1:43210', href: 'https://127.0.0.1:43210/', pathname: '/' },
    __AGY_RPC_BUS__: {
      subscribeQuotaSummary: cb => { busQuotaCb = cb; return () => { busQuotaCb = null; }; },
      subscribeRedux: cb => { busReduxCb = cb; return () => { busReduxCb = null; }; },
    },
    __agyAccounts: {
      parseQuotaResetMs,
      classifyQuotaWindow,
      normalizeQuotaSummaryPayload,
      extractReduxQuotaSummary,
    },
    __agyNativeBindings: { names: {} },
    document: {
      cookie: '',
      title: 'Antigravity',
      body: { firstElementChild: mockRootEl },
      getElementById: id => (id === 'root' ? mockRootEl : null),
      querySelector: () => mockRootEl,
      querySelectorAll: () => [],
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  // Verify extractReduxQuotaSummary NEVER forges Date.now() for untimestamped userStatus fallback
  const untimestampedExtracted = extractReduxQuotaSummary({ userStatus: reduxState.userStatus });
  assert.equal(untimestampedExtracted.fetchedAt, 0);

  vm.runInNewContext(clientSrc, sandbox, { filename: 'native-client.js' });
  const adapter = sandbox.__agyNativeAdapter;
  const events = [];
  const unsub = adapter.subscribeQuota(ev => events.push(ev));

  // Initial Redux emits 56%
  assert.equal(events.length, 1);
  assert.equal(events[0].response.groups[0].buckets[0].remainingFraction, 0.56);

  // User clicks 5H -> __AGY_RPC_BUS__ pushes fresh 30% / 57% with tFresh
  busQuotaCb({
    fetchedAt: tFresh,
    source: 'rpc',
    response: {
      groups: [
        {
          displayName: 'Gemini Models',
          buckets: [
            { bucketId: 'g_5h', windowName: '5h', remainingFraction: 0.30 },
            { bucketId: 'g_7d', windowName: '7d', remainingFraction: 0.57 },
          ],
        },
      ],
    },
  });
  assert.equal(events.length, 2);
  assert.equal(events[1].response.groups[0].buckets[0].remainingFraction, 0.30);
  assert.equal(sandbox.__agyLastPassiveQuota?.fetchedAt, tFresh);

  // Subsequent Redux ticks (still holding stale 56% / 63%, and even untimestamped userStatus) MUST NOT revert!
  busReduxCb();
  reduxState = { userStatus: reduxState.userStatus, authState: reduxState.authState };
  busReduxCb();
  assert.equal(events.length, 2, 'stale/untimestamped Redux ticks must NEVER overwrite fresh passive 30%');
  const readAfter = adapter.readCachedLocalQuota();
  assert.equal(readAfter.response.groups[0].buckets[0].remainingFraction, 0.30);

  unsub();
  adapter.dispose();
  assert.equal(sandbox.__agyLastPassiveQuota, undefined);
});

test('all modified native_ui scripts compile cleanly as valid JS', () => {
  for (const rel of [
    'assets/native_ui/native-bindings.js',
    'assets/native_ui/native-client.js',
    'assets/native_ui/native-panels.js',
    'assets/native_ui/native-ui.js',
  ]) {
    const src = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.doesNotThrow(() => new vm.Script(src, { filename: rel }), `${rel} must parse cleanly`);
  }
});
