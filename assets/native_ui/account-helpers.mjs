export function resolveCurrentAccount(store, capabilities) {
  const accounts = Array.isArray(store?.accounts) ? store.accounts : [];
  const email = String(capabilities?.email || '').trim();
  if (!email) {
    if (store?.switchPending) return null;
    return accounts.find(account => account.id === store?.activeId) || null;
  }

  const key = email.toLowerCase();
  const saved = accounts.find(account => String(account.email || '').trim().toLowerCase() === key);
  return saved || {
    id: 'live-current',
    email,
    name: capabilities.name || email.split('@')[0],
    alias: '',
    avatarUrl: capabilities.avatarUrl || '',
    tier: { id: capabilities.planId || capabilities.subscription?.id || '', name: capabilities.plan || capabilities.subscription?.label || '' }
  };
}

export function quotaGroupMeta(group = {}, index = 0) {
  const displayName = String(group.displayName || '').trim();
  const bucketIds = (Array.isArray(group.buckets) ? group.buckets : []).map(b => String(b?.bucketId || '')).join(' ');
  const combined = `${displayName} ${bucketIds}`;
  if (/argon/i.test(combined)) {
    return { key: 'argon', shortName: 'Argon', compactName: 'Argon' };
  }
  if (/claude|gpt|openai|\b3p\b/i.test(combined)) {
    return { key: 'claude', shortName: 'Claude / GPT', compactName: 'Claude/GPT' };
  }
  if (/gemini/i.test(combined)) {
    return { key: 'gemini', shortName: 'Gemini', compactName: 'Gemini' };
  }
  const slug = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const label = displayName || `Group ${index + 1}`;
  return { key: slug || `group-${index}`, shortName: label, compactName: label };
}

export function resolveModelQuotaGroup(modelLabel = '', groups = []) {
  let raw = String(modelLabel || '').trim();
  if (!raw) return '';
  if (/^orchestrator\b/i.test(raw)) {
    const inner = raw.match(/\(([^)]+)\)/);
    if (inner?.[1]) raw = inner[1].trim();
  }
  const list = Array.isArray(groups) ? groups : [];
  const hasGroups = list.length > 0;
  const groupKeys = hasGroups
    ? list.map((g, i) => (typeof g?.key === 'string' && g.key) ? g.key : quotaGroupMeta(g, i).key)
    : [];
  const hasArgon = !hasGroups || groupKeys.includes('argon');
  if (hasArgon && /argon/i.test(raw)) return 'argon';
  if (/claude|gpt|openai|\b3p\b/i.test(raw)) return 'claude';
  if (/gemini|orchestrator|argon/i.test(raw)) return 'gemini';
  return '';
}

export function parseQuotaResetMs(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return value > 1e8 && value < 1e11 ? Math.round(value * 1000) : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed);
      if (!Number.isFinite(num)) return null;
      return num > 1e8 && num < 1e11 ? Math.round(num * 1000) : num;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (!value || typeof value !== 'object') return null;
  if (value.seconds !== undefined && value.seconds !== null) {
    const sec = Number(value.seconds);
    if (!Number.isFinite(sec)) return null;
    const nanos = Number(value.nanos);
    return Math.round(sec * 1000) + (Number.isFinite(nanos) ? Math.floor(nanos / 1e6) : 0);
  }
  return null;
}

export function classifyQuotaWindow(bucket = {}) {
  const direct = String(bucket?.window || bucket?.windowName || '').trim();
  if (/^(?:week(?:ly)?|7[\s_-]*d(?:ays?)?|seven[\s_-]*days?|每周|周限额|周)$/i.test(direct)) {
    return 'weekly';
  }
  if (/^(?:5[\s_-]*h(?:ours?)?|five[\s_-]*hours?|5\s*小时|五小时)$/i.test(direct)) {
    return '5h';
  }
  const hint = `${bucket?.bucketId || bucket?.id || ''} ${bucket?.displayName || ''} ${bucket?.description || ''}`;
  if (/week(?:ly)?|7[\s_-]*d(?:ays?)?|seven[\s_-]*days?|每周|周限额/i.test(hint)) {
    return 'weekly';
  }
  if (/5[\s_-]*h(?:ours?)?|five[\s_-]*hours?|5\s*小时|五小时/i.test(hint)) {
    return '5h';
  }
  return '5h';
}

function readRawBucketFraction(bucket = {}) {
  if (!bucket || typeof bucket !== 'object') return null;
  let raw = null;
  if (bucket.remaining && typeof bucket.remaining === 'object' && bucket.remaining.case === 'remainingFraction' && bucket.remaining.value !== undefined) {
    raw = bucket.remaining.value;
  } else if (bucket.remainingFraction !== undefined && bucket.remainingFraction !== null) {
    raw = bucket.remainingFraction;
  } else if (bucket.remaining_fraction !== undefined && bucket.remaining_fraction !== null) {
    raw = bucket.remaining_fraction;
  } else if (typeof bucket.remainingPercent === 'number' && Number.isFinite(bucket.remainingPercent)) {
    raw = bucket.remainingPercent / 100;
  }
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? Math.max(0, Math.min(1, num)) : null;
}

function inferFlatBucketGroupName(bucket = {}) {
  const explicit = String(bucket?.groupDisplayName || bucket?.groupName || bucket?.groupKey || bucket?.groupId || '').trim();
  if (explicit) return explicit;
  const combined = `${bucket?.bucketId || bucket?.id || ''} ${bucket?.displayName || ''}`;
  if (/argon/i.test(combined)) return 'Argon';
  if (/claude|anthropic|gpt|openai|\b3p\b/i.test(combined)) return 'Claude / GPT';
  if (/gemini/i.test(combined)) return 'Gemini';
  return 'Quota';
}

export function normalizeQuotaSummaryPayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let base = raw;
  if (base.quotaSummary && typeof base.quotaSummary === 'object') {
    base = base.quotaSummary;
  } else if (base.response && typeof base.response === 'object') {
    base = base.response.quotaSummary && typeof base.response.quotaSummary === 'object'
      ? base.response.quotaSummary
      : base.response;
  }
  if (!base || typeof base !== 'object') return null;

  const readFailed = Boolean(base.readFailed);
  let rawGroups = Array.isArray(base.groups) ? base.groups : null;
  if ((!rawGroups || !rawGroups.length) && Array.isArray(base.buckets) && base.buckets.length) {
    const grouped = new Map();
    for (const b of base.buckets) {
      if (!b || typeof b !== 'object' || b.disabled === true) continue;
      const gName = inferFlatBucketGroupName(b);
      const key = gName.toLowerCase();
      if (!grouped.has(key)) grouped.set(key, { displayName: gName, buckets: [] });
      grouped.get(key).buckets.push(b);
    }
    rawGroups = [...grouped.values()];
  }
  if (!Array.isArray(rawGroups)) return null;

  const groups = [];
  for (const g of rawGroups) {
    if (!g || typeof g !== 'object') continue;
    const displayName = String(g.displayName || g.display_name || g.groupKey || g.groupId || g.name || '').trim();
    const description = typeof g.description === 'string' && g.description.trim() ? g.description.trim() : '';
    const byWindow = new Map();
    for (const b of (Array.isArray(g.buckets) ? g.buckets : [])) {
      if (!b || typeof b !== 'object' || b.disabled === true) continue;
      const remainingFraction = readRawBucketFraction(b);
      if (remainingFraction === null) continue;
      const window = classifyQuotaWindow(b);
      const rawResetMs = parseQuotaResetMs(b.resetTime ?? b.resetTimeMs ?? b.reset_time ?? b.reset_time_ms);
      const resetTimeMs = (remainingFraction >= 1 && b.description === '') ? null : rawResetMs;
      const label = typeof b.displayName === 'string' && b.displayName.trim() ? b.displayName.trim() : '';
      const entry = {
        bucketId: String(b.bucketId || b.bucket_id || b.id || window),
        window,
        remainingFraction,
        resetTimeMs,
        ...(label ? { displayName: label } : {})
      };
      const prev = byWindow.get(window);
      if (!prev) {
        byWindow.set(window, entry);
      } else {
        const prevLabeled = Boolean(prev.displayName);
        const curLabeled = Boolean(entry.displayName);
        if ((curLabeled && !prevLabeled) || (curLabeled === prevLabeled && entry.remainingFraction < prev.remainingFraction)) {
          byWindow.set(window, entry);
        }
      }
    }
    const buckets = [byWindow.get('5h'), byWindow.get('weekly')].filter(Boolean);
    if (!buckets.length) continue;
    groups.push({
      displayName: displayName || 'Quota',
      ...(description ? { description } : {}),
      buckets
    });
  }

  return {
    groups,
    readFailed,
    stale: readFailed,
    ...(base.modelAvailabilities !== undefined ? { modelAvailabilities: base.modelAvailabilities } : {}),
    ...(base.bankedResets !== undefined ? { bankedResets: base.bankedResets } : {})
  };
}

export function extractReduxQuotaSummary(state) {
  if (!state || typeof state !== 'object') return null;
  const queries = state.modelQuotaApi?.queries;
  if (queries && typeof queries === 'object') {
    const entries = Object.entries(queries).filter(([key, q]) => (
      !/^scope:/i.test(key) && q && typeof q === 'object' && q.data && typeof q.data === 'object'
    ));
    let bestFresh = null;
    let bestStale = null;
    for (const [key, q] of entries) {
      const normalized = normalizeQuotaSummaryPayload(q.data);
      if (!normalized || !normalized.groups.length) continue;
      const ts = Number(q.fulfilledTimeStamp) || 0;
      const isRejected = q.status === 'rejected';
      const isStale = isRejected || normalized.readFailed;
      const isAll = key === 'all';
      const candidate = {
        response: { ...normalized, stale: isStale },
        fetchedAt: ts > 0 ? ts : Date.now(),
        stale: isStale,
        source: `redux:${key}`
      };
      if (!isStale) {
        if (!bestFresh || (isAll && bestFresh.source !== 'redux:all') || (isAll === (bestFresh.source === 'redux:all') && ts > bestFresh.fetchedAt)) {
          bestFresh = candidate;
        }
      } else if (!bestStale || ts > bestStale.fetchedAt) {
        bestStale = candidate;
      }
    }
    if (bestFresh) return bestFresh;
    if (bestStale) return bestStale;
  }

  for (const [src, raw] of [
    ['redux:userStatus', state.userStatus?.quotaSummary],
    ['redux:quota', state.quota],
    ['redux:userQuota', state.userQuota]
  ]) {
    const normalized = normalizeQuotaSummaryPayload(raw);
    if (normalized && normalized.groups.length) {
      return {
        response: normalized,
        fetchedAt: Date.now(),
        stale: Boolean(normalized.stale),
        source: src
      };
    }
  }
  return null;
}

export function accountBucketStatus(bucket = {}, now = Date.now(), opts = {}) {
  const isActive = Boolean(opts?.isActive);
  const syncedAtMs = Number.isFinite(opts?.syncedAtMs) ? opts.syncedAtMs : null;
  const rawFraction = readRawBucketFraction(bucket);
  const rawResetMs = parseQuotaResetMs(bucket.resetTimeMs ?? bucket.resetTime ?? bucket.reset_time_ms ?? bucket.reset_time);
  const resetTimeMs = (rawFraction != null && rawFraction >= 1 && bucket.description === '') ? null : rawResetMs;
  const window = classifyQuotaWindow(bucket);
  const snapshotAfterReset = syncedAtMs != null && resetTimeMs != null && syncedAtMs >= resetTimeMs;
  const isReset = Boolean(
    !isActive &&
    !snapshotAfterReset &&
    resetTimeMs != null &&
    now >= resetTimeMs &&
    rawFraction != null &&
    rawFraction < 1
  );
  const effectiveFraction = isReset ? 1 : rawFraction;
  const tone = effectiveFraction == null
    ? 'unknown'
    : effectiveFraction < 0.1
      ? 'critical'
      : effectiveFraction < 0.25
        ? 'warning'
        : 'ok';
  return {
    bucketId: bucket.bucketId || '',
    window,
    rawFraction,
    effectiveFraction,
    resetTimeMs,
    isReset,
    tone
  };
}

export function summarizeAccountQuota(account = {}, now = Date.now(), opts = {}) {
  const isActive = Boolean(opts?.isActive);
  const syncedAtMs = Number.isFinite(opts?.syncedAtMs)
    ? opts.syncedAtMs
    : (Number.isFinite(account?.syncedAtMs) ? account.syncedAtMs : null);
  const bucketOpts = { isActive, syncedAtMs };
  const seenKeys = new Set();
  const groups = (Array.isArray(account.groups) ? account.groups : []).map((g, index) => {
    const meta = quotaGroupMeta(g, index);
    let key = meta.key;
    if (seenKeys.has(key)) key = `${key}-${index}`;
    seenKeys.add(key);
    return {
      displayName: g.displayName || meta.shortName,
      shortName: meta.shortName,
      compactName: meta.compactName,
      key,
      buckets: (Array.isArray(g.buckets) ? g.buckets : [])
        .filter(b => b && b.disabled !== true)
        .map(b => accountBucketStatus(b, now, bucketOpts))
    };
  });
  const allBuckets = groups.flatMap(g => g.buckets);
  let lowestBucket = null;
  for (const b of allBuckets) {
    if (b.effectiveFraction == null) continue;
    if (!lowestBucket || b.effectiveFraction < lowestBucket.effectiveFraction ||
      (b.effectiveFraction === lowestBucket.effectiveFraction && b.window === '5h' && lowestBucket.window !== '5h')) {
      lowestBucket = b;
    }
  }
  const hasResetBucket = allBuckets.some(b => b.isReset);
  const overallTone = allBuckets.some(b => b.tone === 'critical')
    ? 'critical'
    : allBuckets.some(b => b.tone === 'warning')
      ? 'warning'
      : lowestBucket != null
        ? 'ok'
        : 'unknown';
  return { groups, lowestBucket, hasResetBucket, overallTone };
}

export function formatRelativeTime(timestampMs, now = Date.now(), language = 'zh-CN') {
  if (!Number.isFinite(timestampMs)) return '-';
  const en = language === 'en', tw = language === 'zh-TW';
  const diffSec = Math.max(0, Math.floor((now - timestampMs) / 1000));
  if (!en && !language.startsWith('zh-')) {
    const relative = new Intl.RelativeTimeFormat(language, {numeric:'auto'});
    if (diffSec < 60) return relative.format(0,'second');
    const [unit, divisor] = diffSec < 3600 ? ['minute',60] : diffSec < 86400 ? ['hour',3600] : ['day',86400];
    return relative.format(-Math.floor(diffSec/divisor),unit);
  }
  if (diffSec < 60) return en ? 'Just now' : tw ? '剛剛' : '刚刚';
  if (diffSec < 3600) {
    const m = Math.floor(diffSec / 60);
    return en ? `${m}m ago` : tw ? `${m} 分鐘前` : `${m} 分钟前`;
  }
  if (diffSec < 86400) {
    const h = Math.floor(diffSec / 3600);
    return en ? `${h}h ago` : tw ? `${h} 小時前` : `${h} 小时前`;
  }
  const d = Math.floor(diffSec / 86400);
  return en ? `${d}d ago` : `${d} 天前`;
}

export function formatResetCountdown(resetTimeMs, now = Date.now(), language = 'zh-CN') {
  if (!Number.isFinite(resetTimeMs)) return '';
  const en = language === 'en', tw = language === 'zh-TW';
  const diffMs = resetTimeMs - now;
  if (diffMs <= 0) return '';
  const totalMin = Math.max(1, Math.ceil(diffMs / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (!en && !language.startsWith('zh-')) {
    const duration = [[days,'day'],[hours,'hour'],[mins,'minute']].filter(([value])=>value).slice(0,2)
      .map(([value,unit])=>new Intl.NumberFormat(language,{style:'unit',unit,unitDisplay:'short'}).format(value)).join(' ');
    const labels = {fr:'Réinitialisation dans',ja:'リセットまで',ko:'초기화까지',de:'Zurücksetzung in',es:'Se restablece en',ru:'Сброс через',vi:'Đặt lại sau','pt-BR':'Redefine em',tr:'Sıfırlanmasına',th:'รีเซ็ตใน'};
    return `${labels[language] || 'Resets in'} ${duration}`;
  }
  if (days > 0) {
    if (en) return hours > 0 ? `Resets in ${days}d ${hours}h` : `Resets in ${days}d`;
    return tw
      ? (hours > 0 ? `${days} 天 ${hours} 小時後重置` : `${days} 天後重置`)
      : (hours > 0 ? `${days} 天 ${hours} 小时后重置` : `${days} 天后重置`);
  }
  if (hours > 0) {
    if (en) return mins > 0 ? `Resets in ${hours}h ${mins}m` : `Resets in ${hours}h`;
    return tw
      ? (mins > 0 ? `${hours} 小時 ${mins} 分鐘後重置` : `${hours} 小時後重置`)
      : (mins > 0 ? `${hours} 小时 ${mins} 分钟后重置` : `${hours} 小时后重置`);
  }
  return en ? `Resets in ${mins}m` : tw ? `${mins} 分鐘後重置` : `${mins} 分钟后重置`;
}

export function formatCompactCountdown(resetTimeMs, now = Date.now()) {
  if (!Number.isFinite(resetTimeMs)) return '';
  const diffMs = resetTimeMs - now;
  if (diffMs <= 0) return '';
  const totalMin = Math.max(1, Math.ceil(diffMs / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

export function formatInlineQuotaReset(
  resetTimeMs,
  now = Date.now(),
  language = 'zh-CN',
  { compact = false, isReset = false, showResetWhenPast = false } = {}
) {
  const lang = String(language || 'zh-CN');
  const isZh = lang.startsWith('zh-');
  const isTw = lang === 'zh-TW';
  if (isReset) return isZh ? '已重置' : 'Reset';
  if (!Number.isFinite(resetTimeMs)) return '';
  const diffMs = resetTimeMs - now;
  if (diffMs <= 0) return showResetWhenPast ? (isZh ? '已重置' : 'Reset') : '';
  const totalMin = Math.max(1, Math.ceil(diffMs / 60000));
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (isZh) {
    const hUnit = compact ? (isTw ? '時' : '时') : (isTw ? '小時' : '小时');
    if (days > 0) return hours > 0 ? `${days}天${hours}${hUnit}` : `${days}天`;
    if (hours > 0) return mins > 0 ? `${hours}${hUnit}${mins}分` : `${hours}${hUnit}`;
    return `${mins}分`;
  }
  if (compact) {
    if (days > 0) return hours > 0 ? `${days}d${hours}h` : `${days}d`;
    if (hours > 0) return mins > 0 ? `${hours}h${mins}m` : `${hours}h`;
    return `${mins}m`;
  }
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

export function accountInitials(account = {}) {
  const source = String(account.name || account.email || account.alias || 'A').trim();
  return Array.from(source)[0]?.toUpperCase() || 'A';
}

export function normalizeModelCapability(label = '') {
  let raw = String(label || '').trim();
  if (!raw) return '';
  if (/^orchestrator\b/i.test(raw)) {
    const inner = raw.match(/\(([^)]+)\)/);
    if (inner?.[1]) raw = inner[1].trim();
  }
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/\b(minimal|low|medium|high|xhigh|max|thinking|extra\s+high)\b/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/(claude-(?:opus|sonnet|haiku)-\d+)\.(\d+)/g, '$1-$2')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function isFreeTier(account = {}) {
  const txt = `${account?.tier?.id || ''} ${account?.tier?.name || ''}`.toLowerCase();
  return /\bfree\b|g1-free/.test(txt);
}

export function accountSupportsModel(account = {}, activeModel = '', depletedGroupKey = '') {
  const norm = normalizeModelCapability(activeModel);
  const activeGroup = activeModel ? resolveModelQuotaGroup(activeModel) : '';
  const wantGroup = depletedGroupKey || activeGroup;
  const avail = Array.isArray(account?.availableModels)
    ? account.availableModels.map(normalizeModelCapability).filter(Boolean)
    : [];
  if (norm && avail.length > 0) {
    const matched = avail.some(m => m === norm || m.startsWith(`${norm}-`) || norm.startsWith(`${m}-`));
    if (!matched) return false;
  }
  const summary = summarizeAccountQuota(account);
  const groupKeys = new Set(summary.groups.map(g => g.key));
  if (wantGroup === 'gemini') {
    if (groupKeys.size > 0 && !groupKeys.has('gemini')) return false;
  }
  if (wantGroup === 'claude' || activeGroup === 'claude') {
    if (groupKeys.size > 0 && !groupKeys.has('claude')) return false;
    if (isFreeTier(account) && !groupKeys.has('claude')) return false;
  }
  if (wantGroup === 'argon' || activeGroup === 'argon') {
    if (groupKeys.size > 0 && !groupKeys.has('argon')) return false;
    if (isFreeTier(account)) return false;
  }
  if (norm && /gemini-4-(?:neon|carbon)|claude-opus/i.test(norm) && isFreeTier(account)) {
    return false;
  }
  return true;
}

export function rankAutoSwitchCandidates(
  accounts = [],
  activeId = '',
  depletedGroupKey = '',
  now = Date.now(),
  minFraction = 0.05,
  { activeModel = '', autoSwitchQuotaGroup = 'any' } = {}
) {
  const mode = ['any', 'active', 'gemini', 'claude'].includes(autoSwitchQuotaGroup) ? autoSwitchQuotaGroup : 'any';
  const resolvedActiveGroup = activeModel ? resolveModelQuotaGroup(activeModel) : '';
  const targetGroupKey = (mode === 'gemini' || mode === 'claude')
    ? mode
    : mode === 'active'
      ? ((depletedGroupKey === 'gemini' && resolvedActiveGroup === 'argon') ? 'gemini' : (resolvedActiveGroup || depletedGroupKey))
      : depletedGroupKey;
  const effectiveActiveModel = (mode === 'gemini' || mode === 'claude')
    ? (resolvedActiveGroup === mode ? activeModel : '')
    : activeModel;
  const eligible = [];
  for (const acct of accounts || []) {
    if (!acct || acct.id === activeId || acct.disabled || acct.hasCredential === false) continue;
    if (!accountSupportsModel(acct, effectiveActiveModel, targetGroupKey)) continue;
    const summary = summarizeAccountQuota(acct, now);
    let targetGroup = null;
    if (targetGroupKey) {
      const matching = summary.groups.find(g => g.key === targetGroupKey);
      if (!matching && summary.groups.length > 0) continue;
      targetGroup = matching || null;
    } else {
      targetGroup = summary.groups[0] || null;
    }
    const allBuckets = targetGroup ? targetGroup.buckets : summary.groups.flatMap(g => g.buckets);
    const b5 = allBuckets.find(b => b.window === '5h');
    const bw = allBuckets.find(b => b.window === 'weekly');
    if (b5 && b5.effectiveFraction != null && b5.effectiveFraction <= minFraction) continue;
    if (bw && bw.effectiveFraction != null && bw.effectiveFraction <= minFraction) continue;
    const score5h = b5?.effectiveFraction ?? (bw?.effectiveFraction ?? 0.5);
    const scoreWeekly = bw?.effectiveFraction ?? 1;
    // Prefer finishing an account whose 7-day weekly timer is already ticking (with >= 15% left)
    // before prematurely activating a brand-new untouched 100% weekly account.
    const activeWeeklyReady = Boolean(
      bw &&
      bw.resetTimeMs != null &&
      bw.resetTimeMs > now &&
      !bw.isReset &&
      bw.effectiveFraction != null &&
      bw.effectiveFraction < 1 &&
      bw.effectiveFraction >= 0.15 &&
      score5h >= 0.15
    );
    eligible.push({ acct, score5h, scoreWeekly, activeWeeklyReady, lastUsed: acct.lastUsedAtMs || 0 });
  }
  eligible.sort((a, b) => {
    if (a.activeWeeklyReady !== b.activeWeeklyReady) return a.activeWeeklyReady ? -1 : 1;
    if (b.score5h !== a.score5h) return b.score5h - a.score5h;
    if (b.scoreWeekly !== a.scoreWeekly) return b.scoreWeekly - a.scoreWeekly;
    return a.lastUsed - b.lastUsed;
  });
  return eligible;
}

export function selectAutoSwitchCandidate(
  accounts = [],
  activeId = '',
  depletedGroupKey = '',
  now = Date.now(),
  minFraction = 0.05,
  options = {}
) {
  return rankAutoSwitchCandidates(accounts, activeId, depletedGroupKey, now, minFraction, options)[0]?.acct || null;
}
