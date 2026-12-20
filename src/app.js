import {
  LINE_META,
  REGIONS,
  ROOM_TYPES,
  edges,
  hubById,
  hubs,
  stationById,
  stations,
} from './data/mrt.js';
import { checklistCategories, checklistItemIds } from './data/checklist.js';
import { translate } from './data/i18n.js';
import {
  buildGraph,
  computeShortestPaths,
  evaluateCommuteOverlap,
} from './core/commute.js';
import { calculateTrueCost, evaluateFairRent } from './core/cost.js';
import {
  DEFAULT_SHARE_STATE,
  buildExternalLinks,
  decodeStateFromQuery,
  encodeStateToQuery,
} from './core/links.js';
import { renderMrtMap } from './ui/map.js';
import { downloadSummaryCard, renderSummaryCard } from './ui/card.js';

const STORAGE_KEYS = Object.freeze({
  language: 'sgrc-language',
  checklist: 'sgrc-checklist',
});

const MAX_COMMUTERS = 3;
const MIN_COMMUTE_MINUTES = 5;
const MAX_COMMUTE_MINUTES = 120;
const TABS = Object.freeze(['find', 'cost', 'links', 'checklist']);
const SVG_NS = 'http://www.w3.org/2000/svg';

const COST_LIMITS = Object.freeze({
  utilities: Object.freeze({ min: 0, max: 2000 }),
  wifi: Object.freeze({ min: 0, max: 500 }),
  airconAmortization: Object.freeze({ min: 0, max: 1000 }),
  transport: Object.freeze({ min: 0, max: 3000 }),
  leaseMonths: Object.freeze({ min: 1, max: 48 }),
  depositMonths: Object.freeze({ min: 0, max: 3 }),
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const toFiniteNumber = (value, fallback) => {
  if (value === '' || value === null || value === undefined) return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const numberFormatter = new Intl.NumberFormat('en-SG', {
  maximumFractionDigits: 0,
});

const formatNumber = (value) => numberFormatter.format(Math.round(toFiniteNumber(value, 0)));
const formatSGD = (value) => `S$${formatNumber(value)}`;

const byId = (id) => document.getElementById(id);

const createEl = (tag, className = '', text = null) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== null) element.textContent = String(text);
  return element;
};

const createIcon = (name) => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
};

const createDot = () => createEl('span', 'context-sep');

const readStorage = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStorage = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in private or file-restricted contexts.
  }
};

const els = {
  brand: document.querySelector('.brand'),
  languageButtons: Array.from(document.querySelectorAll('[data-lang-button]')),
  tabList: document.querySelector('.tool-tabs'),
  tabButtons: Array.from(document.querySelectorAll('[role="tab"][data-tab]')),
  tabPanels: Array.from(document.querySelectorAll('[role="tabpanel"][data-panel]')),
  mapLegend: document.querySelector('.map-legend'),
  mapScroll: byId('map-scroll'),
  dialogKicker: document.querySelector('#share-dialog .dialog-head .section-kicker'),
  commuterList: byId('commuter-list'),
  addCommuter: byId('add-commuter'),
  commuterLimitMessage: byId('commuter-limit-message'),
  finderRoomTypes: byId('finder-room-types'),
  costRoomTypes: byId('cost-room-types'),
  budgetInput: byId('budget-input'),
  regionSelect: byId('region-select'),
  resultsTitle: byId('results-title'),
  resultsSubtitle: byId('results-subtitle'),
  resultsCount: byId('results-count'),
  resultsCountLabel: byId('results-count-label'),
  resultsList: byId('results-list'),
  mrtMap: byId('mrt-map'),
  stationInspector: byId('station-inspector'),
  costStation: byId('cost-station'),
  quotedRent: byId('quoted-rent'),
  costUtilities: byId('cost-utilities'),
  costWifi: byId('cost-wifi'),
  costAircon: byId('cost-aircon'),
  costTransport: byId('cost-transport'),
  costLease: byId('cost-lease'),
  costDeposit: byId('cost-deposit'),
  fairRentOutput: byId('fair-rent-output'),
  trueCostOutput: byId('true-cost-output'),
  resetCosts: byId('reset-costs'),
  linkContext: byId('link-context'),
  linkAnchors: Array.from(document.querySelectorAll('[data-link-key]')),
  xhsPhraseZh: byId('xhs-phrase-zh'),
  xhsPhraseEn: byId('xhs-phrase-en'),
  copyXhsButtons: Array.from(document.querySelectorAll('[data-copy-xhs]')),
  checklistCategories: byId('checklist-categories'),
  checklistProgressText: byId('checklist-progress-text'),
  checklistProgressTrack: byId('checklist-progress-track'),
  checklistProgressBar: byId('checklist-progress-bar'),
  checklistDone: byId('checklist-done'),
  resetChecklist: byId('reset-checklist'),
  snapshotStation: byId('snapshot-station'),
  snapshotRoom: byId('snapshot-room'),
  snapshotCommuters: byId('snapshot-commuters'),
  snapshotBudget: byId('snapshot-budget'),
  copyPlanTop: byId('copy-plan-top'),
  exportCardTop: byId('export-card-top'),
  shareDialog: byId('share-dialog'),
  summaryCard: byId('summary-card'),
  shareUrl: byId('share-url'),
  copyLinkDialog: byId('copy-link-dialog'),
  downloadCard: byId('download-card'),
  dialogClose: byId('dialog-close'),
  shareMiniSummary: byId('share-mini-summary'),
  toast: byId('toast'),
};

const resultsCountWrap = els.resultsCount.closest('.results-count-wrap');
let state = null;
let overlap = null;
let checkedIds = new Set();
let lastLinks = null;
let toastTimer = 0;
let activeTab = 'find';

const t = (key, params = {}) => translate(state?.lang ?? 'en', key, params);

const localizedName = (record, language = state?.lang ?? 'en') =>
  record?.name?.[language] ?? record?.name?.en ?? record?.id ?? '';

const localizedHubName = (hub, language = state?.lang ?? 'en') =>
  hub?.name?.[language] ?? hub?.name?.en ?? hub?.id ?? '';

const localizedHubShort = (hub, language = state?.lang ?? 'en') =>
  hub?.shortName?.[language] ?? hub?.shortName?.en ?? hub?.id ?? '';

const currentStation = () => stationById[state.selectedStationId] ?? stations[0];

const showToast = (message, duration = 2800) => {
  window.clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  toastTimer = window.setTimeout(() => {
    els.toast.classList.remove('is-visible');
  }, duration);
};

const normalizeState = (rawState) => {
  const clean = rawState && typeof rawState === 'object' ? rawState : {};
  const next = {
    ...DEFAULT_SHARE_STATE,
    ...clean,
    commuters: Array.isArray(clean.commuters) ? clean.commuters : [],
  };

  next.lang = next.lang === 'zh' ? 'zh' : 'en';
  next.roomType = ROOM_TYPES.includes(next.roomType)
    ? next.roomType
    : DEFAULT_SHARE_STATE.roomType;
  next.region = REGIONS.includes(next.region) ? next.region : 'all';
  next.maxRent = clamp(
    Math.round(toFiniteNumber(next.maxRent, DEFAULT_SHARE_STATE.maxRent)),
    300,
    50000,
  );
  next.quotedRent = clamp(
    Math.round(toFiniteNumber(next.quotedRent, DEFAULT_SHARE_STATE.quotedRent)),
    100,
    20000,
  );
  next.utilities = clamp(
    Math.round(toFiniteNumber(next.utilities, DEFAULT_SHARE_STATE.utilities)),
    0,
    2000,
  );
  next.wifi = clamp(
    Math.round(toFiniteNumber(next.wifi, DEFAULT_SHARE_STATE.wifi)),
    0,
    500,
  );
  next.airconAmortization = clamp(
    Math.round(
      toFiniteNumber(next.airconAmortization, DEFAULT_SHARE_STATE.airconAmortization),
    ),
    0,
    1000,
  );
  next.transport = clamp(
    Math.round(toFiniteNumber(next.transport, DEFAULT_SHARE_STATE.transport)),
    0,
    3000,
  );
  next.leaseMonths = clamp(
    Math.round(toFiniteNumber(next.leaseMonths, DEFAULT_SHARE_STATE.leaseMonths)),
    1,
    48,
  );
  next.depositMonths = clamp(
    toFiniteNumber(next.depositMonths, DEFAULT_SHARE_STATE.depositMonths),
    0,
    3,
  );

  const normalizedCommuters = [];
  for (const item of next.commuters.slice(0, MAX_COMMUTERS)) {
    const hub = hubById[item?.hubId];
    if (!hub) continue;
    normalizedCommuters.push({
      hubId: hub.id,
      maxMinutes: clamp(
        Math.round(toFiniteNumber(item.maxMinutes, hub.defaultMaxMinutes ?? 35)),
        MIN_COMMUTE_MINUTES,
        MAX_COMMUTE_MINUTES,
      ),
    });
  }
  next.commuters =
    normalizedCommuters.length > 0
      ? normalizedCommuters
      : DEFAULT_SHARE_STATE.commuters.map((item) => ({ ...item }));

  if (typeof next.selectedStationId !== 'string' || !stationById[next.selectedStationId]) {
    next.selectedStationId = stationById[DEFAULT_SHARE_STATE.selectedStationId]
      ? DEFAULT_SHARE_STATE.selectedStationId
      : stations[0].id;
  }

  return next;
};

const createInitialState = () => {
  const validHubIds = hubs.map((hub) => hub.id);
  const decoded = decodeStateFromQuery(window.location.search, validHubIds, ROOM_TYPES);
  const explicitLang = new URLSearchParams(window.location.search).get('lang');
  const savedLang = readStorage(STORAGE_KEYS.language);
  const resolvedLang =
    explicitLang === 'zh' || explicitLang === 'en'
      ? explicitLang
      : savedLang === 'zh' || savedLang === 'en'
        ? savedLang
        : decoded.lang;

  return normalizeState({ ...decoded, lang: resolvedLang });
};

const loadChecklistProgress = () => {
  const validIds = new Set(checklistItemIds);
  const raw = readStorage(STORAGE_KEYS.checklist);
  const loaded = new Set();
  if (!raw) return loaded;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const id of parsed) {
        if (typeof id === 'string' && validIds.has(id)) loaded.add(id);
      }
    }
  } catch {
    // Ignore corrupt local state and start with an empty checklist.
  }
  return loaded;
};

const saveChecklistProgress = () => {
  const validIds = checklistItemIds.filter((id) => checkedIds.has(id));
  writeStorage(STORAGE_KEYS.checklist, JSON.stringify(validIds));
};

const overlapParams = () => ({
  commuters: state.commuters.map((item) => ({ ...item })),
  roomType: state.roomType,
  maxRent: state.maxRent,
  region: state.region,
});

const ensureSelectedStation = () => {
  const selected = stationById[state.selectedStationId];
  if (selected && selected.rents?.[state.roomType]) return;
  state.selectedStationId =
    overlap?.matches?.[0]?.stationId ??
    (stationById[DEFAULT_SHARE_STATE.selectedStationId]
      ? DEFAULT_SHARE_STATE.selectedStationId
      : stations[0].id);
};

const recomputeOverlap = () => {
  overlap = evaluateCommuteOverlap(overlapParams());
  ensureSelectedStation();
  return overlap;
};

const buildShareUrl = () => {
  const url = new URL(window.location.href);
  url.search = `?${encodeStateToQuery(state)}`;
  url.hash = '';
  return url.toString();
};

const syncUrl = () => {
  try {
    const url = new URL(window.location.href);
    url.search = `?${encodeStateToQuery(state)}`;
    window.history.replaceState({ plan: true }, '', url);
  } catch {
    // URL sync is best-effort when opened directly from file://.
  }
};

const setMeta = (selector, value) => {
  const element = document.head.querySelector(selector);
  if (element) element.setAttribute('content', value);
};

const renderLanguageButtons = () => {
  els.languageButtons.forEach((button) => {
    const active = button.dataset.langButton === state.lang;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
};

const applyStaticLanguage = () => {
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
  document.title = t('meta.title');
  setMeta('meta[name="description"]', t('meta.description'));
  setMeta('meta[property="og:title"]', t('meta.title'));
  setMeta('meta[property="og:description"]', t('meta.description'));
  setMeta('meta[name="twitter:title"]', t('meta.title'));
  setMeta('meta[name="twitter:description"]', t('meta.description'));
  setMeta('meta[property="og:locale"]', state.lang === 'zh' ? 'zh_CN' : 'en_SG');
  setMeta('meta[property="og:locale:alternate"]', state.lang === 'zh' ? 'en_SG' : 'zh_CN');

  document.querySelectorAll('[data-i18n]').forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-title]').forEach((element) => {
    element.title = t(element.dataset.i18nTitle);
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach((element) => {
    element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
  });

  if (els.brand) els.brand.setAttribute('aria-label', t('brand.homeAria'));
  if (els.mapLegend) els.mapLegend.setAttribute('aria-label', t('map.legendLabel'));
  if (els.mapScroll) els.mapScroll.setAttribute('aria-label', t('map.scrollAria'));
  if (els.dialogKicker) els.dialogKicker.textContent = t('share.kicker');

  renderLanguageButtons();
};

const removeCommuter = (index) => {
  if (state.commuters.length <= 1) {
    showToast(t('toast.minCommuters'));
    return;
  }
  state.commuters.splice(index, 1);
  renderCommuters();
  handlePlanInputChange();
};

const handlePlanInputChange = () => {
  recomputeOverlap();
  renderSnapshot();
  renderResults();
  renderMapAndInspector();
  renderLinks();
  renderFairRent();
  renderTrueCost();
  syncUrl();
};

const addCommuter = () => {
  if (state.commuters.length >= MAX_COMMUTERS) {
    showToast(t('toast.maxCommuters'));
    return;
  }
  const usedHubIds = new Set(state.commuters.map((item) => item.hubId));
  const hub = hubs.find((item) => !usedHubIds.has(item.id)) ?? hubs[0];
  state.commuters.push({
    hubId: hub.id,
    maxMinutes: hub.defaultMaxMinutes ?? 35,
  });
  renderCommuters({ focusIndex: state.commuters.length - 1 });
  handlePlanInputChange();
};

const attachCommuterNumberInput = (input, range, commuter) => {
  const apply = (normalize) => {
    const raw = input.value.trim();
    if (raw === '') {
      if (normalize) input.value = String(commuter.maxMinutes);
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      if (normalize) input.value = String(commuter.maxMinutes);
      return;
    }
    const minutes = clamp(
      Math.round(parsed),
      MIN_COMMUTE_MINUTES,
      MAX_COMMUTE_MINUTES,
    );
    commuter.maxMinutes = minutes;
    range.value = String(minutes);
    if (normalize) input.value = String(minutes);
    handlePlanInputChange();
  };

  range.addEventListener('input', () => {
    const minutes = clamp(
      Math.round(toFiniteNumber(range.value, commuter.maxMinutes)),
      MIN_COMMUTE_MINUTES,
      MAX_COMMUTE_MINUTES,
    );
    commuter.maxMinutes = minutes;
    input.value = String(minutes);
    handlePlanInputChange();
  });
  input.addEventListener('input', () => apply(false));
  input.addEventListener('change', () => apply(true));
  input.addEventListener('blur', () => apply(true));
};

const renderCommuters = ({ focusIndex = null } = {}) => {
  els.commuterList.replaceChildren();

  state.commuters.forEach((commuter, index) => {
    const card = createEl('div', 'commuter-card');
    const head = createEl('div', 'commuter-card-head');
    const title = createEl('span', 'commuter-title');
    title.append(
      createEl('span', 'commuter-number', String(index + 1)),
      createEl('span', '', t('finder.commuterShort')),
    );

    const removeButton = createEl('button', 'icon-btn commuter-remove');
    removeButton.type = 'button';
    removeButton.disabled = state.commuters.length <= 1;
    removeButton.title = t('tooltip.removeCommuter');
    removeButton.setAttribute(
      'aria-label',
      `${t('tooltip.removeCommuter')} · ${t('finder.commuter', { number: index + 1 })}`,
    );
    removeButton.append(createIcon('trash'));
    removeButton.addEventListener('click', () => removeCommuter(index));
    head.append(title, removeButton);

    const fields = createEl('div', 'commuter-fields');
    const hubField = createEl('div', 'field-group');
    const hubLabel = createEl('label', 'field-label', t('finder.homeBase'));
    const hubSelect = createEl('select', 'select-input');
    hubSelect.id = `commuter-hub-${index}`;
    hubLabel.htmlFor = hubSelect.id;
    hubs.forEach((hub) => {
      const option = document.createElement('option');
      option.value = hub.id;
      option.textContent = localizedHubName(hub);
      hubSelect.append(option);
    });
    hubSelect.value = commuter.hubId;
    hubSelect.addEventListener('change', () => {
      if (!hubById[hubSelect.value]) return;
      commuter.hubId = hubSelect.value;
      handlePlanInputChange();
    });
    hubField.append(hubLabel, hubSelect);

    const maxField = createEl('div', 'field-group');
    const maxLabel = createEl('label', 'field-label', t('finder.maxCommute'));
    const rangeWrap = createEl('div', 'commuter-range');
    const rangeField = createEl('div', 'range-field');
    const range = document.createElement('input');
    range.type = 'range';
    range.id = `commuter-range-${index}`;
    range.min = String(MIN_COMMUTE_MINUTES);
    range.max = String(MAX_COMMUTE_MINUTES);
    range.step = '1';
    range.value = String(commuter.maxMinutes);
    range.setAttribute(
      'aria-label',
      `${t('finder.maxCommute')} · ${t('finder.commuter', { number: index + 1 })}`,
    );
    rangeField.append(range, createEl('span', 'range-unit', t('common.minUnit')));

    const numberInput = createEl('input', 'number-input');
    numberInput.type = 'number';
    numberInput.id = `commuter-number-${index}`;
    numberInput.min = String(MIN_COMMUTE_MINUTES);
    numberInput.max = String(MAX_COMMUTE_MINUTES);
    numberInput.step = '1';
    numberInput.value = String(commuter.maxMinutes);
    numberInput.setAttribute(
      'aria-label',
      `${t('finder.maxCommute')} · ${t('finder.commuter', { number: index + 1 })}`,
    );

    maxLabel.htmlFor = range.id;
    rangeWrap.append(rangeField, numberInput);
    maxField.append(maxLabel, rangeWrap);
    fields.append(hubField, maxField);
    card.append(head, fields);
    els.commuterList.append(card);

    attachCommuterNumberInput(numberInput, range, commuter);
  });

  const atLimit = state.commuters.length >= MAX_COMMUTERS;
  els.addCommuter.disabled = atLimit;
  els.commuterLimitMessage.hidden = !atLimit;
  els.commuterLimitMessage.textContent = atLimit ? t('finder.limitHint') : '';

  if (focusIndex !== null) {
    const select = byId(`commuter-hub-${focusIndex}`);
    if (select) select.focus();
  }
};

const syncRoomChoices = () => {
  [els.finderRoomTypes, els.costRoomTypes].forEach((container) => {
    container.querySelectorAll('input[type="radio"]').forEach((input) => {
      input.checked = input.value === state.roomType;
    });
  });
};

const renderRoomChoices = () => {
  const buildChoices = (container, inputName) => {
    container.replaceChildren();
    ROOM_TYPES.forEach((roomType) => {
      const label = createEl('label', 'choice-option');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = inputName;
      input.value = roomType;
      input.checked = roomType === state.roomType;

      const box = createEl('span', 'choice-box');
      box.append(
        createEl('strong', '', t(`room.${roomType}`)),
        createEl('small', '', t(`room.${roomType}Hint`)),
      );
      label.append(input, box);
      container.append(label);
    });
  };

  buildChoices(els.finderRoomTypes, 'finder-room-type');
  buildChoices(els.costRoomTypes, 'cost-room-type');
};

const handleRoomTypeChange = (roomType) => {
  if (!ROOM_TYPES.includes(roomType) || roomType === state.roomType) return;
  state.roomType = roomType;
  syncRoomChoices();
  recomputeOverlap();
  renderSnapshot();
  renderResults();
  renderMapAndInspector();
  renderLinks();
  renderFairRent();
  renderTrueCost();
  syncUrl();
};

const renderCostStationOptions = () => {
  const locale = state.lang === 'zh' ? 'zh-Hans-CN' : 'en-SG';
  const sorted = [...stations].sort((a, b) =>
    localizedName(a).localeCompare(localizedName(b), locale),
  );
  els.costStation.replaceChildren();
  sorted.forEach((station) => {
    const option = document.createElement('option');
    option.value = station.id;
    option.textContent = `${localizedName(station)} · ${station.lines.join(' / ')}`;
    els.costStation.append(option);
  });
  els.costStation.value = state.selectedStationId;
};

const syncCostInputs = () => {
  els.budgetInput.value = String(state.maxRent);
  els.regionSelect.value = state.region;
  els.quotedRent.value = String(state.quotedRent);
  els.costUtilities.value = String(state.utilities);
  els.costWifi.value = String(state.wifi);
  els.costAircon.value = String(state.airconAmortization);
  els.costTransport.value = String(state.transport);
  els.costLease.value = String(state.leaseMonths);
  els.costDeposit.value = String(state.depositMonths);
};

const renderSnapshot = () => {
  const station = currentStation();
  els.snapshotStation.textContent = localizedName(station);
  els.snapshotRoom.textContent = t(`room.${state.roomType}`);
  els.snapshotBudget.textContent = formatSGD(state.maxRent);
  els.snapshotCommuters.replaceChildren();

  state.commuters.forEach((commuter) => {
    const hub = hubById[commuter.hubId];
    if (!hub) return;
    const row = createEl('div', 'snapshot-commuter');
    row.append(
      createEl('span', '', localizedHubShort(hub)),
      createEl(
        'strong',
        '',
        `≤ ${t('common.minShort', { minutes: commuter.maxMinutes })}`,
      ),
    );
    els.snapshotCommuters.append(row);
  });
};

const renderResults = () => {
  const station = currentStation();
  const matches = overlap?.matches ?? [];
  const usedNear = Boolean(overlap?.usedNearMatches);

  els.resultsTitle.textContent = localizedName(station);
  const titleText = t(usedNear ? 'results.nearTitle' : 'results.strictTitle', {
    count: matches.length,
  });
  const subtitleText = t(usedNear ? 'results.nearSub' : 'results.strictSub');
  els.resultsSubtitle.textContent = `${titleText} · ${subtitleText}`;
  els.resultsCount.textContent = String(matches.length);
  els.resultsCountLabel.textContent = t('results.matchesLabel');
  if (resultsCountWrap) resultsCountWrap.classList.toggle('is-near', usedNear);

  els.resultsList.replaceChildren();
  if (matches.length === 0) {
    els.resultsList.append(createEl('div', 'empty-state', t('results.none')));
    return;
  }

  matches.forEach((match, index) => {
    const matchStation = match.station ?? stationById[match.stationId];
    if (!matchStation) return;
    const isSelected = match.stationId === state.selectedStationId;
    const isNear = match.matchType === 'near';

    const card = createEl('button', `result-card${isSelected ? ' is-selected' : ''}`);
    card.type = 'button';
    card.dataset.stationId = match.stationId;
    card.setAttribute(
      'aria-label',
      t('results.matchAria', {
        station: localizedName(matchStation),
        rank: match.rank ?? index + 1,
      }),
    );
    if (isSelected) card.setAttribute('aria-current', 'true');

    card.append(createEl('span', 'result-rank', String(match.rank ?? index + 1)));

    const main = createEl('span', 'result-main');
    const nameRow = createEl('span', 'result-name-row');
    nameRow.append(createEl('span', 'result-name', localizedName(matchStation)));
    const lineBadges = createEl('span', 'line-badges');
    matchStation.lines.forEach((line) => {
      const meta = LINE_META[line];
      const badge = createEl('span', 'line-badge', line);
      if (meta) {
        badge.style.backgroundColor = meta.color;
        badge.style.color = meta.text;
      }
      lineBadges.append(badge);
    });
    nameRow.append(lineBadges);

    const sub = createEl('span', 'result-sub');
    sub.append(
      createEl(
        'span',
        `match-pill${isNear ? ' is-near' : ''}`,
        t(isNear ? 'results.near' : 'results.exact'),
      ),
    );
    if (index === 0) {
      sub.append(createEl('span', '', '·'), createEl('span', '', t('results.bestFor')));
    }
    if (isSelected) {
      sub.append(
        createEl('span', '', '·'),
        createEl('span', 'match-pill', t('results.selected')),
      );
    }
    main.append(nameRow, sub);

    const commutes = createEl('span', 'result-commutes');
    match.commutes.forEach((commute) => {
      const pill = createEl(
        'span',
        `commute-pill${commute.within ? '' : ' is-over'}`,
      );
      const hubName =
        commute.hubShortName?.[state.lang] ?? commute.hubShortName?.en ?? commute.hubId;
      pill.append(
        createEl('span', '', hubName),
        createEl(
          'strong',
          '',
          t('common.minShort', { minutes: Math.round(commute.minutes) }),
        ),
      );
      pill.title = `${hubName}: ${Math.round(commute.minutes)} ${t('common.minUnit')} (${
        commute.transfers === 0
          ? t('common.direct')
          : t('common.transferCount', { count: commute.transfers })
      })`;
      commutes.append(pill);
    });

    const rent = createEl('span', 'result-rent');
    const range = match.rentRange;
    rent.append(
      createEl(
        'strong',
        '',
        range ? `${formatSGD(range.low)}–${formatNumber(range.high)}` : '—',
      ),
    );
    if (match.budgetShortfall > 0) {
      rent.append(
        createEl(
          'small',
          'is-over',
          t('results.budgetOver', { amount: Math.round(match.budgetShortfall) }),
        ),
      );
    } else {
      rent.append(
        createEl(
          'small',
          'is-good',
          t('results.budgetFits', { amount: Math.round(match.budgetHeadroom) }),
        ),
      );
    }

    card.append(main, commutes, rent);
    card.addEventListener('click', () => {
      const focusResult = document.activeElement === card;
      selectStation(match.stationId, { setQuote: true, showToast: true, focusResult });
    });
    els.resultsList.append(card);
  });
};

const graph = buildGraph(stations, edges);
const pathCache = new Map();

const pathsFromHub = (hubStationId) => {
  if (!pathCache.has(hubStationId)) {
    pathCache.set(hubStationId, computeShortestPaths(graph, hubStationId, 4));
  }
  return pathCache.get(hubStationId);
};

const scrollTabsIntoView = () => {
  if (!els.tabList) return;
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  els.tabList.scrollIntoView({
    behavior: reduceMotion ? 'auto' : 'smooth',
    block: 'start',
  });
};

const renderInspector = () => {
  const station = currentStation();
  const otherLang = state.lang === 'zh' ? 'en' : 'zh';
  const fragment = document.createDocumentFragment();

  const head = createEl('div', 'inspector-head');
  head.append(
    createEl('p', 'inspector-kicker', t('map.selectedLabel')),
    createEl('h3', 'inspector-name', localizedName(station)),
  );
  const altName = station.name?.[otherLang];
  if (altName) head.append(createEl('p', 'inspector-alt-name', altName));

  const lineRow = createEl('div', 'inspector-line-row');
  station.lines.forEach((line) => {
    const meta = LINE_META[line];
    const chip = createEl('span', 'line-chip', meta?.[state.lang] ?? meta?.en ?? line);
    if (meta) {
      chip.style.backgroundColor = meta.color;
      chip.style.color = meta.text;
    }
    lineRow.append(chip);
  });
  head.append(lineRow);

  if (Array.isArray(station.tags) && station.tags.length > 0) {
    const tags = createEl('div', 'inspector-tags');
    station.tags.forEach((tag) => {
      tags.append(createEl('span', 'tag', t(`tags.${tag}`)));
    });
    head.append(tags);
  }

  const commutesSection = createEl(
    'div',
    'inspector-section inspector-section-commutes',
  );
  commutesSection.append(createEl('h4', '', t('station.commutesTitle')));
  const commutes = createEl('div', 'inspector-commutes');
  state.commuters.forEach((commuter) => {
    const hub = hubById[commuter.hubId];
    if (!hub) return;
    const path = pathsFromHub(hub.stationId).get(station.id);
    if (!path) return;
    const minutes = path.totalMinutes + hub.accessMinutes;
    const row = createEl(
      'div',
      `inspector-commute${minutes <= commuter.maxMinutes ? '' : ' is-over'}`,
    );
    const label = createEl('span', '', localizedHubShort(hub));
    const transferText =
      path.transfers === 0
        ? t('common.direct')
        : t('common.transferCount', { count: path.transfers });
    label.append(
      createEl(
        'small',
        '',
        `${transferText} · ${t('common.hubAccess', { minutes: hub.accessMinutes })}`,
      ),
    );
    row.append(
      label,
      createEl('strong', '', t('common.minShort', { minutes: Math.round(minutes) })),
    );
    commutes.append(row);
  });
  commutesSection.append(commutes);

  const rentsSection = createEl('div', 'inspector-section inspector-section-rents');
  rentsSection.append(createEl('h4', '', t('station.roomBands')));
  const rentTable = createEl('div', 'rent-table');
  ROOM_TYPES.forEach((roomType) => {
    const range = station.rents?.[roomType];
    if (!range) return;
    const row = createEl(
      'div',
      `rent-row${roomType === state.roomType ? ' is-current' : ''}`,
    );
    row.append(
      createEl('span', '', t(`room.${roomType}`)),
      createEl('strong', '', `${formatSGD(range.low)}–${formatNumber(range.high)}`),
    );
    rentTable.append(row);
  });
  rentsSection.append(
    rentTable,
    createEl('p', 'inspector-note', t('station.rentNote')),
  );

  const actions = createEl('div', 'inspector-actions');
  const costButton = createEl('button', 'btn btn-secondary');
  costButton.type = 'button';
  costButton.append(createEl('span', '', t('station.openCost')), createIcon('arrow'));
  costButton.addEventListener('click', () => {
    activateTab('cost');
    scrollTabsIntoView();
  });
  const linksButton = createEl('button', 'btn btn-primary');
  linksButton.type = 'button';
  linksButton.append(createEl('span', '', t('station.openLinks')), createIcon('arrow'));
  linksButton.addEventListener('click', () => {
    activateTab('links');
    scrollTabsIntoView();
  });
  actions.append(costButton, linksButton);

  fragment.append(head, commutesSection, rentsSection, actions);
  els.stationInspector.replaceChildren(fragment);
};

const renderMapAndInspector = () => {
  renderMrtMap(els.mrtMap, {
    stations,
    edges,
    hubs,
    activeHubIds: state.commuters.map((commuter) => commuter.hubId),
    matches: overlap?.matches ?? [],
    selectedStationId: state.selectedStationId,
    language: state.lang,
    onStationSelect: (stationId) => {
      selectStation(stationId, { setQuote: true, showToast: true });
    },
  });
  renderInspector();
};

const renderLinks = () => {
  const station = currentStation();
  lastLinks = buildExternalLinks({
    station,
    roomType: state.roomType,
    budget: state.maxRent,
  });

  els.linkAnchors.forEach((anchor) => {
    const url = lastLinks[anchor.dataset.linkKey];
    if (typeof url !== 'string' || !url.startsWith('https://')) return;
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
  });

  els.linkContext.replaceChildren(
    createEl('span', '', t('links.contextLabel')),
    createEl('strong', '', localizedName(station)),
    createDot(),
    createEl('span', '', t(`room.${state.roomType}`)),
    createDot(),
    createEl('span', '', formatSGD(state.maxRent)),
    createEl('span', 'context-note', t('links.contextNote')),
  );
  els.xhsPhraseZh.textContent = lastLinks.xiaohongshu.zh;
  els.xhsPhraseEn.textContent = lastLinks.xiaohongshu.en;
};

const renderFairRent = () => {
  const station = currentStation();
  const result = evaluateFairRent(station, state.roomType, state.quotedRent);
  els.fairRentOutput.replaceChildren();

  if (!result.valid) {
    const card = createEl('div', 'fair-card');
    card.append(createEl('p', 'fair-hint', t('cost.invalidRent')));
    els.fairRentOutput.append(card);
    return;
  }

  const status = result.status;
  const card = createEl('div', `fair-card status-${status}`);
  const top = createEl('div', 'fair-top');
  const titleWrap = createEl('div', 'fair-title-wrap');
  titleWrap.append(createEl('h3', '', t('cost.fairTitle')));
  const badge = createEl('span', 'status-badge');
  badge.append(
    createIcon(status === 'high' ? 'alert' : status === 'below' ? 'info' : 'check'),
    createEl('span', '', t(`cost.${status}`)),
  );
  titleWrap.append(badge);

  const pct = Math.abs(result.pctDiff) < 0.05 ? 0 : result.pctDiff;
  const diff = createEl('div', 'fair-diff', `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`);
  diff.append(createEl('small', '', t('cost.difference')));
  top.append(titleWrap, diff);

  const domainMin = Math.min(result.range.low, result.fairLow) * 0.86;
  const domainMax = Math.max(result.range.high, result.fairHigh) * 1.14;
  const domainSpan = Math.max(1, domainMax - domainMin);
  const clampPct = (value) => clamp(value, 0, 100);
  const windowStart = clampPct(((result.fairLow - domainMin) / domainSpan) * 100);
  const windowEnd = clampPct(((result.fairHigh - domainMin) / domainSpan) * 100);
  const markerPos = clampPct(((result.quotedRent - domainMin) / domainSpan) * 100);

  const meter = createEl('div', 'fair-meter');
  meter.setAttribute('aria-hidden', 'true');
  const track = createEl('div', 'fair-meter-track');
  const fairWindow = createEl('div', 'fair-meter-window');
  fairWindow.style.left = `${windowStart}%`;
  fairWindow.style.width = `${Math.max(2, windowEnd - windowStart)}%`;
  track.append(fairWindow);
  const marker = createEl('div', 'fair-meter-marker');
  marker.style.left = `${markerPos}%`;
  const meterLabels = createEl('div', 'fair-meter-labels');
  meterLabels.append(
    createEl('span', '', formatSGD(domainMin)),
    createEl(
      'span',
      '',
      `${formatSGD(result.fairLow)}–${formatNumber(result.fairHigh)}`,
    ),
    createEl('span', '', formatSGD(domainMax)),
  );
  meter.append(track, marker, meterLabels);

  const stats = createEl('div', 'fair-stats');
  const addStat = (label, value) => {
    const item = createEl('div', 'fair-stat');
    item.append(createEl('span', '', label), createEl('strong', '', value));
    stats.append(item);
  };
  addStat(
    t('cost.range'),
    `${formatSGD(result.range.low)}–${formatNumber(result.range.high)}`,
  );
  addStat(t('cost.midpoint'), formatSGD(result.midpoint));
  addStat(
    t('cost.fairWindow'),
    `${formatSGD(result.fairLow)}–${formatNumber(result.fairHigh)}`,
  );

  card.append(
    top,
    meter,
    stats,
    createEl('p', 'fair-hint', t(`cost.${status}Hint`)),
  );
  els.fairRentOutput.append(card);
};

const createCostMetric = ({ className, label, value, unit = '', note = '' }) => {
  const metric = createEl('div', `cost-metric ${className}`);
  metric.append(createEl('span', '', label));
  const strong = document.createElement('strong');
  strong.append(document.createTextNode(value));
  if (unit) strong.append(createEl('small', '', unit));
  metric.append(strong);
  if (note) metric.append(createEl('p', '', note));
  return metric;
};

const appendCostLine = (container, label, value, { small = '', total = false } = {}) => {
  const line = createEl('div', `cost-line${total ? ' is-total' : ''}`);
  const left = createEl('span', '', label);
  if (small) left.append(createEl('small', '', small));
  line.append(left, createEl('strong', '', value));
  container.append(line);
};

const renderTrueCost = () => {
  const cost = calculateTrueCost({
    baseRent: state.quotedRent,
    utilities: state.utilities,
    wifi: state.wifi,
    airconAmortization: state.airconAmortization,
    transport: state.transport,
    leaseMonths: state.leaseMonths,
    depositMonths: state.depositMonths,
  });
  els.trueCostOutput.replaceChildren();

  if (!cost.valid) {
    const card = createEl('div', 'cost-detail-card');
    card.append(createEl('p', 'cost-formula', t('cost.invalidRent')));
    els.trueCostOutput.append(card);
    return;
  }

  const extrasTotal =
    cost.utilities + cost.wifi + cost.airconAmortization + cost.transport;
  const totalOverLease = cost.monthlyRecurring * cost.leaseMonths + cost.stampDuty;

  const hero = createEl('div', 'cost-hero-grid');
  hero.append(
    createCostMetric({
      className: 'is-primary',
      label: t('cost.monthlyTotal'),
      value: formatSGD(cost.monthlyAmortizedTotal),
      unit: t('cost.perMonth'),
      note: `${t('cost.baseRent')} ${formatSGD(cost.baseRent)} + ${t('cost.recurringExtras')}`,
    }),
    createCostMetric({
      className: 'is-teal',
      label: t('cost.upfrontCash'),
      value: formatSGD(cost.upfrontCash),
      note: t('cost.upfrontFormula'),
    }),
    createCostMetric({
      className: 'is-amber',
      label: t('cost.income'),
      value: formatSGD(cost.recommendedGrossIncome),
      unit: t('cost.perMonth'),
      note: t('cost.incomeHint'),
    }),
  );

  const detailGrid = createEl('div', 'cost-detail-grid');

  const monthlyCard = createEl('div', 'cost-detail-card');
  monthlyCard.append(createEl('h4', '', t('cost.breakdown')));
  appendCostLine(monthlyCard, t('cost.baseRent'), formatSGD(cost.baseRent));
  appendCostLine(monthlyCard, t('cost.recurringExtras'), formatSGD(extrasTotal));
  appendCostLine(monthlyCard, t('cost.stampAmortized'), formatSGD(cost.monthlyStampDuty), {
    small: `${formatSGD(cost.stampDuty)} ÷ ${cost.leaseMonths} ${t('cost.monthsUnit')}`,
  });
  appendCostLine(monthlyCard, t('cost.monthlyTotal'), formatSGD(cost.monthlyAmortizedTotal), {
    total: true,
  });

  const upfrontCard = createEl('div', 'cost-detail-card');
  upfrontCard.append(createEl('h4', '', t('cost.upfrontCash')));
  appendCostLine(upfrontCard, t('cost.firstMonth'), formatSGD(cost.firstMonthRent));
  appendCostLine(upfrontCard, t('cost.depositLine'), formatSGD(cost.deposit), {
    small: `${cost.depositMonths} × ${formatSGD(cost.baseRent)}`,
  });
  appendCostLine(upfrontCard, t('cost.stampDuty'), formatSGD(cost.stampDuty), {
    small: t('cost.stampFormula'),
  });
  appendCostLine(upfrontCard, t('cost.upfrontCash'), formatSGD(cost.upfrontCash), {
    total: true,
  });
  appendCostLine(
    upfrontCard,
    t('cost.overLease', { months: cost.leaseMonths }),
    formatSGD(totalOverLease),
    { small: t('cost.totalLeaseFormula') },
  );
  upfrontCard.append(createEl('p', 'cost-formula', t('cost.stampFormula')));

  detailGrid.append(monthlyCard, upfrontCard);
  els.trueCostOutput.append(hero, detailGrid);
};

const updateChecklistProgress = () => {
  const total = checklistItemIds.length;
  const checked = checklistItemIds.filter((id) => checkedIds.has(id)).length;
  const pct = total === 0 ? 0 : Math.round((checked / total) * 100);
  els.checklistProgressText.textContent = `${checked} / ${total}`;
  els.checklistProgressBar.style.width = `${pct}%`;
  els.checklistProgressTrack.setAttribute('aria-valuenow', String(pct));
  els.checklistDone.hidden = checked !== total || total === 0;
};

const renderChecklist = () => {
  els.checklistCategories.replaceChildren();

  checklistCategories.forEach((category) => {
    const section = createEl('article', 'checklist-category');
    const head = createEl('div', 'checklist-category-head');
    const copy = createEl('div');
    copy.append(
      createEl('h3', '', category.title[state.lang] ?? category.title.en),
      createEl('p', '', category.intro[state.lang] ?? category.intro.en),
    );
    head.append(createEl('span', 'category-number', category.number), copy);

    const items = createEl('div', 'checklist-items');
    category.items.forEach((item) => {
      const checked = checkedIds.has(item.id);
      const label = createEl('label', `check-item${checked ? ' is-checked' : ''}`);
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.dataset.checkId = item.id;
      input.checked = checked;

      const body = createEl('span', 'check-item-body');
      const titleRow = createEl('span', 'check-item-title-row');
      titleRow.append(
        createEl('strong', '', item.title[state.lang] ?? item.title.en),
        createEl(
          'span',
          `severity severity-${item.severity}`,
          t(`checklist.${item.severity}`),
        ),
      );
      body.append(
        titleRow,
        createEl('p', '', item.detail[state.lang] ?? item.detail.en),
      );
      label.append(input, body);
      items.append(label);
    });

    section.append(head, items);
    els.checklistCategories.append(section);
  });

  updateChecklistProgress();
};

const setRoomType = (roomType) => {
  handleRoomTypeChange(roomType);
};

const selectStation = (
  stationId,
  { setQuote = true, showToast: shouldToast = true, focusResult = false } = {},
) => {
  const station = stationById[stationId];
  if (!station) return;

  state.selectedStationId = stationId;
  els.costStation.value = stationId;
  if (setQuote) {
    const range = station.rents?.[state.roomType];
    if (range) {
      state.quotedRent = Math.round((range.low + range.high) / 2);
      els.quotedRent.value = String(state.quotedRent);
    }
  }

  renderSnapshot();
  renderResults();
  renderMapAndInspector();
  renderLinks();
  renderFairRent();
  renderTrueCost();
  syncUrl();

  if (focusResult) {
    window.requestAnimationFrame(() => {
      const selectedCard = els.resultsList.querySelector('.result-card.is-selected');
      if (selectedCard) selectedCard.focus({ preventScroll: true });
    });
  }
  if (shouldToast) {
    showToast(t('toast.stationLoaded', { station: localizedName(station) }));
  }
};

const activateTab = (tabName, { focus = false } = {}) => {
  if (!TABS.includes(tabName)) return;
  activeTab = tabName;
  els.tabButtons.forEach((button) => {
    const isActive = button.dataset.tab === tabName;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
    button.tabIndex = isActive ? 0 : -1;
    if (isActive && focus) button.focus();
  });
  els.tabPanels.forEach((panel) => {
    const isActive = panel.dataset.panel === tabName;
    panel.classList.toggle('is-active', isActive);
    panel.hidden = !isActive;
  });
};

const buildShareSummary = () => {
  const station = currentStation();
  const commuterText = state.commuters
    .map((commuter) => {
      const hub = hubById[commuter.hubId];
      const name = localizedHubShort(hub);
      return `${name} ≤ ${t('common.minShort', { minutes: commuter.maxMinutes })}`;
    })
    .join(' + ');

  return t('share.wechat', {
    commuters: commuterText,
    room: t(`room.${state.roomType}`),
    budget: formatNumber(state.maxRent),
    station: localizedName(station),
  });
};

const renderShareDialog = () => {
  const currentOverlap = overlap ?? recomputeOverlap();
  els.shareUrl.value = buildShareUrl();
  els.shareMiniSummary.textContent = buildShareSummary();
  try {
    renderSummaryCard(els.summaryCard, {
      state,
      language: state.lang,
      hubs,
      matches: currentOverlap.matches,
      usedNearMatches: currentOverlap.usedNearMatches,
    });
  } catch (error) {
    console.error(error);
    showToast(t('toast.exportFailed'));
  }
};

const openShareDialog = () => {
  renderShareDialog();
  if (typeof els.shareDialog.showModal === 'function') {
    if (!els.shareDialog.open) els.shareDialog.showModal();
  } else {
    els.shareDialog.setAttribute('open', '');
  }
  document.body.classList.add('dialog-open');
};

const closeShareDialog = () => {
  if (typeof els.shareDialog.close === 'function' && els.shareDialog.open) {
    els.shareDialog.close();
  } else {
    els.shareDialog.removeAttribute('open');
  }
  document.body.classList.remove('dialog-open');
};

const copyText = async (text) => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the selection-based copy path.
  }

  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', '');
  helper.style.position = 'fixed';
  helper.style.top = '-9999px';
  helper.style.opacity = '0';
  document.body.append(helper);
  helper.focus();
  helper.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  helper.remove();
  return copied;
};

const copyPlanLinkFromTop = async () => {
  syncUrl();
  const url = buildShareUrl();
  const copied = await copyText(url);
  if (copied) {
    showToast(t('toast.linkCopied'));
    return;
  }
  openShareDialog();
  els.shareUrl.focus();
  els.shareUrl.select();
  showToast(t('toast.linkCopyFailed'));
};

const copyPlanLinkFromDialog = async () => {
  els.shareUrl.value = buildShareUrl();
  const copied = await copyText(els.shareUrl.value);
  if (copied) {
    showToast(t('toast.linkCopied'));
  } else {
    els.shareUrl.focus();
    els.shareUrl.select();
    showToast(t('toast.linkCopyFailed'));
  }
};

const downloadCard = async () => {
  try {
    renderShareDialog();
    const filename = `sg-rent-compass-${state.selectedStationId}-${state.roomType}.png`;
    await downloadSummaryCard(els.summaryCard, filename);
    showToast(t('toast.exportReady'));
  } catch (error) {
    console.error(error);
    showToast(t('toast.exportFailed'));
  }
};

const attachBoundedNumberInput = (
  input,
  { min, max, integer = true, read, write, afterChange },
) => {
  const apply = (normalize) => {
    const raw = input.value.trim();
    if (raw === '') {
      if (normalize) input.value = String(read());
      return;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) {
      if (normalize) input.value = String(read());
      return;
    }
    const next = clamp(integer ? Math.round(parsed) : parsed, min, max);
    write(next);
    if (normalize) input.value = String(next);
    afterChange();
  };

  input.addEventListener('input', () => apply(false));
  input.addEventListener('change', () => apply(true));
  input.addEventListener('blur', () => apply(true));
};

const refreshCost = () => {
  renderFairRent();
  renderTrueCost();
  syncUrl();
};

const bindStaticEvents = () => {
  els.languageButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const nextLang = button.dataset.langButton;
      if ((nextLang !== 'zh' && nextLang !== 'en') || nextLang === state.lang) return;
      state.lang = nextLang;
      writeStorage(STORAGE_KEYS.language, state.lang);
      applyStaticLanguage();
      renderCommuters();
      renderRoomChoices();
      renderCostStationOptions();
      renderSnapshot();
      renderResults();
      renderMapAndInspector();
      renderLinks();
      renderFairRent();
      renderTrueCost();
      renderChecklist();
      if (els.shareDialog.open) renderShareDialog();
      syncUrl();
    });
  });

  els.tabButtons.forEach((button) => {
    button.addEventListener('click', () => activateTab(button.dataset.tab));
  });
  els.tabList.addEventListener('keydown', (event) => {
    const currentIndex = els.tabButtons.indexOf(document.activeElement);
    if (currentIndex < 0) return;
    let nextIndex = currentIndex;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % els.tabButtons.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + els.tabButtons.length) % els.tabButtons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = els.tabButtons.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    activateTab(els.tabButtons[nextIndex].dataset.tab, { focus: true });
  });

  els.addCommuter.addEventListener('click', addCommuter);

  const onRoomChoice = (event) => {
    const input = event.target.closest?.('input[type="radio"]');
    if (!input || !input.checked) return;
    setRoomType(input.value);
  };
  els.finderRoomTypes.addEventListener('change', onRoomChoice);
  els.costRoomTypes.addEventListener('change', onRoomChoice);

  attachBoundedNumberInput(els.budgetInput, {
    min: 300,
    max: 50000,
    read: () => state.maxRent,
    write: (value) => {
      state.maxRent = value;
    },
    afterChange: handlePlanInputChange,
  });

  els.regionSelect.addEventListener('change', () => {
    const nextRegion = REGIONS.includes(els.regionSelect.value)
      ? els.regionSelect.value
      : 'all';
    state.region = nextRegion;
    recomputeOverlap();
    renderResults();
    renderMapAndInspector();
    syncUrl();
  });

  els.costStation.addEventListener('change', () => {
    if (!stationById[els.costStation.value]) return;
    selectStation(els.costStation.value, { setQuote: false, showToast: false });
  });

  attachBoundedNumberInput(els.quotedRent, {
    min: 100,
    max: 20000,
    read: () => state.quotedRent,
    write: (value) => {
      state.quotedRent = value;
    },
    afterChange: refreshCost,
  });

  const costBindings = [
    [els.costUtilities, 'utilities', true],
    [els.costWifi, 'wifi', true],
    [els.costAircon, 'airconAmortization', true],
    [els.costTransport, 'transport', true],
    [els.costLease, 'leaseMonths', true],
    [els.costDeposit, 'depositMonths', false],
  ];
  costBindings.forEach(([input, key, integer]) => {
    attachBoundedNumberInput(input, {
      ...COST_LIMITS[key],
      integer,
      read: () => state[key],
      write: (value) => {
        state[key] = value;
      },
      afterChange: refreshCost,
    });
  });

  els.resetCosts.addEventListener('click', () => {
    state.utilities = DEFAULT_SHARE_STATE.utilities;
    state.wifi = DEFAULT_SHARE_STATE.wifi;
    state.airconAmortization = DEFAULT_SHARE_STATE.airconAmortization;
    state.transport = DEFAULT_SHARE_STATE.transport;
    state.leaseMonths = DEFAULT_SHARE_STATE.leaseMonths;
    state.depositMonths = DEFAULT_SHARE_STATE.depositMonths;
    syncCostInputs();
    refreshCost();
    showToast(t('toast.costReset'));
  });

  els.copyXhsButtons.forEach((button) => {
    button.addEventListener('click', async () => {
      if (!lastLinks) return;
      const which = button.dataset.copyXhs === 'zh' ? 'zh' : 'en';
      const copied = await copyText(lastLinks.xiaohongshu[which]);
      showToast(
        copied
          ? t('toast.phraseCopied')
          : t('toast.linkCopyFailed'),
      );
    });
  });

  els.checklistCategories.addEventListener('change', (event) => {
    const input = event.target.closest?.('input[type="checkbox"][data-check-id]');
    if (!input) return;
    const id = input.dataset.checkId;
    if (!checklistItemIds.includes(id)) return;
    if (input.checked) checkedIds.add(id);
    else checkedIds.delete(id);
    input.closest('.check-item')?.classList.toggle('is-checked', input.checked);
    saveChecklistProgress();
    updateChecklistProgress();
  });

  els.resetChecklist.addEventListener('click', () => {
    checkedIds = new Set();
    saveChecklistProgress();
    renderChecklist();
    showToast(t('checklist.resetToast'));
  });

  els.copyPlanTop.addEventListener('click', copyPlanLinkFromTop);
  els.exportCardTop.addEventListener('click', openShareDialog);
  els.copyLinkDialog.addEventListener('click', copyPlanLinkFromDialog);
  els.downloadCard.addEventListener('click', downloadCard);
  els.dialogClose.addEventListener('click', closeShareDialog);
  els.shareDialog.addEventListener('click', (event) => {
    if (event.target === els.shareDialog) closeShareDialog();
  });
  els.shareDialog.addEventListener('close', () => {
    document.body.classList.remove('dialog-open');
  });
  els.shareDialog.addEventListener('cancel', () => {
    document.body.classList.remove('dialog-open');
  });
};

const init = () => {
  state = createInitialState();
  checkedIds = loadChecklistProgress();
  recomputeOverlap();
  ensureSelectedStation();

  applyStaticLanguage();
  bindStaticEvents();
  renderCommuters();
  renderRoomChoices();
  renderCostStationOptions();
  syncCostInputs();
  renderChecklist();
  renderSnapshot();
  renderResults();
  renderMapAndInspector();
  renderLinks();
  renderFairRent();
  renderTrueCost();
  activateTab('find');
  syncUrl();
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
