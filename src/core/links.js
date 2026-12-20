import { REGIONS, ROOM_TYPES } from '../data/mrt.js';

const SLUG_PATTERN = /^[a-z0-9-]{1,40}$/;

export const DEFAULT_SHARE_STATE = Object.freeze({
  version: 1,
  lang: 'en',
  commuters: Object.freeze([
    Object.freeze({ hubId: 'nus', maxMinutes: 35 }),
    Object.freeze({ hubId: 'cbd', maxMinutes: 35 }),
  ]),
  roomType: 'hdbCommon',
  maxRent: 1300,
  region: 'all',
  selectedStationId: 'kent-ridge',
  quotedRent: 1250,
  utilities: 80,
  wifi: 40,
  airconAmortization: 60,
  transport: 120,
  leaseMonths: 12,
  depositMonths: 1,
});

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const asFiniteNumber = (value, fallback) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const asInteger = (value, fallback, min, max) =>
  Math.round(clamp(asFiniteNumber(value, fallback), min, max));

const normalizeHubList = (list, validHubSet, fallbackList) => {
  const output = [];
  const seen = new Set();
  for (const entry of Array.isArray(list) ? list : []) {
    const hubId = typeof entry?.hubId === 'string' ? entry.hubId : '';
    if (!SLUG_PATTERN.test(hubId) || (validHubSet && !validHubSet.has(hubId)) || seen.has(hubId)) {
      continue;
    }
    seen.add(hubId);
    output.push({
      hubId,
      maxMinutes: asInteger(entry.maxMinutes, 35, 5, 180),
    });
    if (output.length === 3) break;
  }

  if (output.length > 0) return output;

  for (const entry of fallbackList) {
    if (validHubSet && !validHubSet.has(entry.hubId)) continue;
    if (seen.has(entry.hubId)) continue;
    seen.add(entry.hubId);
    output.push({ ...entry });
    if (output.length === 3) break;
  }
  return output;
};

const normalizeShareState = (state = {}, validHubSet = null, validRoomSet = null) => {
  const source = state && typeof state === 'object' ? state : {};
  const roomSet = validRoomSet ?? new Set(ROOM_TYPES);
  const roomType = roomSet.has(source.roomType) ? source.roomType : DEFAULT_SHARE_STATE.roomType;
  const regionSet = new Set(REGIONS);
  const region = regionSet.has(source.region) ? source.region : 'all';
  const selectedStationId =
    typeof source.selectedStationId === 'string' &&
    SLUG_PATTERN.test(source.selectedStationId)
      ? source.selectedStationId
      : DEFAULT_SHARE_STATE.selectedStationId;

  return {
    version: 1,
    lang: source.lang === 'zh' ? 'zh' : 'en',
    commuters: normalizeHubList(
      source.commuters,
      validHubSet,
      DEFAULT_SHARE_STATE.commuters,
    ),
    roomType,
    maxRent: asInteger(source.maxRent, DEFAULT_SHARE_STATE.maxRent, 300, 50000),
    region,
    selectedStationId,
    quotedRent: asInteger(source.quotedRent, DEFAULT_SHARE_STATE.quotedRent, 100, 20000),
    utilities: asInteger(source.utilities, DEFAULT_SHARE_STATE.utilities, 0, 2000),
    wifi: asInteger(source.wifi, DEFAULT_SHARE_STATE.wifi, 0, 500),
    airconAmortization: asInteger(
      source.airconAmortization,
      DEFAULT_SHARE_STATE.airconAmortization,
      0,
      1000,
    ),
    transport: asInteger(source.transport, DEFAULT_SHARE_STATE.transport, 0, 3000),
    leaseMonths: asInteger(source.leaseMonths, DEFAULT_SHARE_STATE.leaseMonths, 1, 48),
    depositMonths: clamp(
      asFiniteNumber(source.depositMonths, DEFAULT_SHARE_STATE.depositMonths),
      0,
      3,
    ),
  };
};

/**
 * Encode the shareable planning state as a compact URL query string.
 * The returned value has no leading question mark.
 */
export function encodeStateToQuery(state) {
  const clean = normalizeShareState(state);
  const params = new URLSearchParams();
  params.set('v', '1');
  params.set('lang', clean.lang);
  params.set(
    'c',
    clean.commuters.map((item) => `${item.hubId}:${item.maxMinutes}`).join(','),
  );
  params.set('rt', clean.roomType);
  params.set('budget', String(clean.maxRent));
  params.set('region', clean.region);
  params.set('sel', clean.selectedStationId);
  params.set('rent', String(clean.quotedRent));
  params.set('u', String(clean.utilities));
  params.set('w', String(clean.wifi));
  params.set('a', String(clean.airconAmortization));
  params.set('t', String(clean.transport));
  params.set('lease', String(clean.leaseMonths));
  params.set('dep', String(clean.depositMonths));
  return params.toString();
}

/**
 * Decode and sanitize shareable query state. Invalid values are ignored and
 * replaced with safe defaults; unknown hubs, room types, and regions are never
 * returned. The legacy `hub` parameter used by guide links is also supported.
 */
export function decodeStateFromQuery(
  searchStr,
  validHubIds = [],
  validRoomTypes = ROOM_TYPES,
) {
  let params;
  try {
    params = new URLSearchParams(
      typeof searchStr === 'string'
        ? searchStr.replace(/^\?/, '')
        : '',
    );
  } catch {
    params = new URLSearchParams();
  }

  const hubIds = Array.isArray(validHubIds)
    ? validHubIds
    : Array.from(validHubIds ?? []);
  const validHubSet = new Set(
    hubIds.filter((id) => typeof id === 'string' && SLUG_PATTERN.test(id)),
  );
  const roomIds = Array.isArray(validRoomTypes)
    ? validRoomTypes
    : Array.from(validRoomTypes ?? []);
  const validRoomSet = new Set(roomIds.filter((id) => ROOM_TYPES.includes(id)));

  let commuters = [];
  const rawCommuters = params.get('c');
  if (rawCommuters) {
    const seenHubs = new Set();
    for (const chunk of rawCommuters.split(',')) {
      const [hubId, rawMinutes] = chunk.split(':');
      if (!validHubSet.has(hubId) || seenHubs.has(hubId)) continue;
      seenHubs.add(hubId);
      commuters.push({
        hubId,
        maxMinutes: asInteger(rawMinutes, 35, 5, 180),
      });
      if (commuters.length === 3) break;
    }
  }

  if (commuters.length === 0) {
    const legacyHub = params.get('hub');
    if (legacyHub && validHubSet.has(legacyHub)) {
      commuters = [
        {
          hubId: legacyHub,
          maxMinutes: asInteger(params.get('max'), 35, 5, 180),
        },
      ];
    }
  }

  const region = params.get('region');
  const selected = params.get('sel');
  const lang = params.get('lang');
  const roomType = params.get('rt');

  return normalizeShareState(
    {
      lang,
      commuters,
      roomType: validRoomSet.has(roomType) ? roomType : undefined,
      maxRent: params.has('budget') ? params.get('budget') : undefined,
      region: REGIONS.includes(region) ? region : undefined,
      selectedStationId:
        selected && SLUG_PATTERN.test(selected) ? selected : undefined,
      quotedRent: params.has('rent') ? params.get('rent') : undefined,
      utilities: params.has('u') ? params.get('u') : undefined,
      wifi: params.has('w') ? params.get('w') : undefined,
      airconAmortization: params.has('a') ? params.get('a') : undefined,
      transport: params.has('t') ? params.get('t') : undefined,
      leaseMonths: params.has('lease') ? params.get('lease') : undefined,
      depositMonths: params.has('dep') ? params.get('dep') : undefined,
    },
    validHubSet,
    validRoomSet.size > 0 ? validRoomSet : new Set(ROOM_TYPES),
  );
}

const ROOM_SEARCH_LABELS = Object.freeze({
  hdbCommon: 'HDB common room',
  condoCommon: 'condo common room',
  condo1BR: 'condo 1 bedroom',
  hdbWhole2BR: 'HDB whole 2 bedroom flat',
});

const ROOM_SEARCH_LABELS_ZH = Object.freeze({
  hdbCommon: 'HDB 普通房',
  condoCommon: '公寓普通房',
  condo1BR: '公寓一房式',
  hdbWhole2BR: 'HDB 整套两房',
});

const cleanText = (value, maxLength = 90) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);

const safeHttpsUrl = (rawUrl, allowedHosts) => {
  const url = new URL(rawUrl);
  if (url.protocol !== 'https:' || !allowedHosts.includes(url.hostname)) {
    throw new Error('Outbound URL failed the HTTPS/host allowlist check');
  }
  return url.toString();
};

/**
 * Build outbound search and official-statistics URLs. User-controlled values
 * are inserted through URLSearchParams / encodeURIComponent, and every URL is
 * checked against an explicit HTTPS host allowlist.
 */
export function buildExternalLinks(params = {}) {
  const station = params.station && typeof params.station === 'object' ? params.station : null;
  const stationEn = cleanText(station?.name?.en ?? params.stationName ?? 'Singapore', 70) || 'Singapore';
  const stationZh = cleanText(station?.name?.zh ?? params.stationNameZh ?? stationEn, 70) || stationEn;
  const roomType = ROOM_TYPES.includes(params.roomType) ? params.roomType : 'hdbCommon';
  const budget = asInteger(params.budget ?? params.maxRent, 1300, 300, 50000);

  const propertyGuruUrl = new URL('https://www.propertyguru.com.sg/property-for-rent');
  propertyGuruUrl.searchParams.set('search', 'true');
  propertyGuruUrl.searchParams.set('freetext', `${ROOM_SEARCH_LABELS[roomType]} ${stationEn}`);
  propertyGuruUrl.searchParams.set('maxprice', String(budget));

  const ninetyNineUrl = new URL('https://www.99.co/singapore/rent');
  ninetyNineUrl.searchParams.set('query', `${ROOM_SEARCH_LABELS[roomType]} ${stationEn}`);
  ninetyNineUrl.searchParams.set('rental_type', 'room');

  const carouselSlug = encodeURIComponent(`${ROOM_SEARCH_LABELS[roomType]} ${stationEn}`);
  const carousellUrl = new URL(`https://www.carousell.sg/search/${carouselSlug}/`);

  const xiaohongshuZh = `新加坡 ${stationZh} 租房｜${ROOM_SEARCH_LABELS_ZH[roomType]}｜预算 S$${budget}`;
  const xiaohongshuEn = `Singapore rental near ${stationEn} | ${ROOM_SEARCH_LABELS[roomType]} | budget S$${budget}`;

  return {
    propertyGuru: safeHttpsUrl(propertyGuruUrl.toString(), ['www.propertyguru.com.sg']),
    ninetyNine: safeHttpsUrl(ninetyNineUrl.toString(), ['www.99.co']),
    carousell: safeHttpsUrl(carousellUrl.toString(), ['www.carousell.sg']),
    hdbStats: safeHttpsUrl(
      'https://www.hdb.gov.sg/business/estatemanagement/renting-out-your-flat/renting-out-your-flat',
      ['www.hdb.gov.sg'],
    ),
    uraStats: safeHttpsUrl(
      'https://www.ura.gov.sg/property-market-information/pmiResidentialRentalByProject',
      ['www.ura.gov.sg'],
    ),
    xiaohongshu: {
      zh: xiaohongshuZh,
      en: xiaohongshuEn,
    },
    context: {
      stationId: station?.id ?? null,
      stationName: { en: stationEn, zh: stationZh },
      roomType,
      budget,
    },
  };
}
