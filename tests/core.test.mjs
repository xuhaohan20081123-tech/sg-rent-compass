import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LINE_META,
  REGIONS,
  ROOM_TYPES,
  edges,
  hubs,
  stationById,
  stations,
} from '../src/data/mrt.js';
import { checklistCategories, checklistItemIds } from '../src/data/checklist.js';
import { i18n, translate } from '../src/data/i18n.js';
import {
  buildGraph,
  computeShortestPaths,
  evaluateCommuteOverlap,
} from '../src/core/commute.js';
import { calculateTrueCost, evaluateFairRent } from '../src/core/cost.js';
import {
  DEFAULT_SHARE_STATE,
  buildExternalLinks,
  decodeStateFromQuery,
  encodeStateToQuery,
} from '../src/core/links.js';

const hubIds = hubs.map((hub) => hub.id);
const graph = buildGraph(stations, edges);

test('curated network contains the required six lines, 50+ stations, 10 hubs, and complete data', () => {
  assert.deepEqual(Object.keys(LINE_META).sort(), ['CC', 'DT', 'EW', 'NE', 'NS', 'TE']);
  assert.ok(stations.length >= 50, `expected at least 50 stations, found ${stations.length}`);
  assert.equal(hubs.length, 10);
  assert.deepEqual(
    hubIds,
    ['nus', 'ntu', 'smu', 'sim-suss', 'kaplan-psb', 'cbd', 'one-north', 'cbp', 'orchard', 'paya-lebar'],
  );

  for (const hub of hubs) {
    assert.ok(stationById[hub.stationId], `${hub.id} references a curated station`);
    assert.ok(hub.name.en && hub.name.zh);
    assert.ok(Number.isFinite(hub.accessMinutes) && hub.accessMinutes > 0);
  }

  for (const station of stations) {
    assert.equal(station.lines.length, new Set(station.lines).size);
    assert.ok(station.name.en && station.name.zh);
    assert.ok(REGIONS.includes(station.region));
    assert.ok(Number.isFinite(station.x) && Number.isFinite(station.y));
    for (const roomType of ROOM_TYPES) {
      const range = station.rents[roomType];
      assert.ok(range.low > 0 && range.high >= range.low, `${station.id} ${roomType}`);
    }
  }
});

test('every station is reachable from every hub', () => {
  for (const hub of hubs) {
    assert.ok(graph.has(hub.stationId), `${hub.id} hub station exists in graph`);
    const paths = computeShortestPaths(graph, hub.stationId);
    assert.equal(paths.size, stations.length, `${hub.id} should reach all stations`);

    for (const station of stations) {
      const path = paths.get(station.id);
      assert.ok(path, `${hub.id} should reach ${station.id}`);
      assert.equal(path.stationId, station.id);
      assert.equal(path.path[0], hub.stationId);
      assert.equal(path.path.at(-1), station.id);
      assert.ok(Number.isFinite(path.totalMinutes));
      assert.ok(Number.isFinite(path.rideMinutes));
      assert.ok(Number.isFinite(path.transferPenaltyMinutes));
      assert.ok(path.totalMinutes >= path.rideMinutes);
      assert.equal(path.transferPenaltyMinutes, path.transfers * 4);
      assert.equal(path.totalMinutes, path.rideMinutes + path.transferPenaltyMinutes);
    }
  }
});

test('Dijkstra applies the default 4-minute transfer penalty and respects an override', () => {
  const withPenalty = computeShortestPaths(graph, 'kent-ridge').get('expo');
  const withoutPenalty = computeShortestPaths(graph, 'kent-ridge', 0).get('expo');

  assert.equal(withPenalty.rideMinutes, 56);
  assert.equal(withPenalty.transfers, 2);
  assert.equal(withPenalty.transferPenaltyMinutes, 8);
  assert.equal(withPenalty.totalMinutes, 64);
  assert.deepEqual(
    withPenalty.segments.map((segment) => segment.line),
    ['CC', 'NE', 'TE'],
  );

  assert.equal(withoutPenalty.rideMinutes, 56);
  assert.equal(withoutPenalty.transferPenaltyMinutes, 0);
  assert.equal(withoutPenalty.totalMinutes, 56);
  assert.equal(withoutPenalty.totalMinutes, withoutPenalty.rideMinutes);
});

test('Dijkstra validates graph inputs and handles invalid penalty values safely', () => {
  assert.throws(() => buildGraph('stations', []), TypeError);
  assert.throws(() => computeShortestPaths(new Map(), 'missing'), RangeError);

  const negativePenalty = computeShortestPaths(graph, 'kent-ridge', -10).get('expo');
  const nanPenalty = computeShortestPaths(graph, 'kent-ridge', Number.NaN).get('expo');
  assert.equal(negativePenalty.totalMinutes, 64);
  assert.equal(nanPenalty.totalMinutes, 64);
});

test('overlap finder ranks the seeded two-commuter demo as strict matches', () => {
  const result = evaluateCommuteOverlap({
    commuters: [
      { hubId: 'nus', maxMinutes: 35 },
      { hubId: 'cbd', maxMinutes: 35 },
    ],
    roomType: 'hdbCommon',
    maxRent: 1300,
    region: 'all',
  });

  assert.equal(result.strictCount, 10);
  assert.equal(result.matches.length, 8);
  assert.equal(result.usedNearMatches, false);
  assert.deepEqual(
    result.matches.map((match) => match.stationId),
    [
      'queenstown',
      'buona-vista',
      'dover',
      'clementi',
      'one-north',
      'chinatown',
      'caldecott',
      'tan-kah-kee',
    ],
  );

  result.matches.forEach((match, index) => {
    assert.equal(match.matchType, 'strict');
    assert.equal(match.rank, index + 1);
    assert.equal(match.isStrict, true);
    assert.equal(match.overMinutes, 0);
    assert.equal(match.budgetShortfall, 0);
    assert.ok(match.rentRange.low <= 1300);
    assert.equal(match.commutes.length, 2);
    for (const commute of match.commutes) {
      assert.ok(commute.minutes <= commute.maxMinutes);
      assert.equal(
        commute.minutes,
        commute.mrtMinutes + commute.accessMinutes,
      );
      assert.equal(commute.within, true);
    }
  });
});

test('overlap finder returns valid ranked strict results for 1, 2, and 3 commuters', () => {
  const scenarios = [
    {
      label: 'one commuter',
      params: {
        commuters: [{ hubId: 'nus', maxMinutes: 35 }],
        roomType: 'hdbCommon',
        maxRent: 1300,
        region: 'all',
      },
    },
    {
      label: 'two commuters',
      params: {
        commuters: [
          { hubId: 'nus', maxMinutes: 35 },
          { hubId: 'cbd', maxMinutes: 35 },
        ],
        roomType: 'hdbCommon',
        maxRent: 1300,
        region: 'all',
      },
    },
    {
      label: 'three commuters',
      params: {
        commuters: [
          { hubId: 'nus', maxMinutes: 40 },
          { hubId: 'cbd', maxMinutes: 40 },
          { hubId: 'one-north', maxMinutes: 40 },
        ],
        roomType: 'hdbCommon',
        maxRent: 1400,
        region: 'all',
      },
    },
  ];

  for (const scenario of scenarios) {
    const result = evaluateCommuteOverlap(scenario.params);
    assert.ok(result.strictCount > 0, `${scenario.label} should have strict matches`);
    assert.ok(result.matches.length > 0);
    assert.ok(result.matches.length <= 8);
    assert.equal(result.usedNearMatches, false);
    assert.equal(result.matches.length, Math.min(8, result.strictCount));

    const expectedCommuterCount = scenario.params.commuters.length;
    result.matches.forEach((match, index) => {
      assert.equal(match.rank, index + 1);
      assert.equal(match.matchType, 'strict');
      assert.equal(match.commutes.length, expectedCommuterCount);
      assert.equal(match.isStrict, true);
      assert.equal(match.overMinutes, 0);
      assert.equal(match.budgetShortfall, 0);
      assert.ok(match.rentRange.low <= scenario.params.maxRent);
      assert.ok(match.maxCommute <= scenario.params.commuters[0].maxMinutes +
        (scenario.label === 'three commuters' ? 0 : 30));
    });

    for (let index = 1; index < result.matches.length; index += 1) {
      const previous = result.matches[index - 1];
      const current = result.matches[index];
      const ordered =
        previous.maxCommute < current.maxCommute ||
        (previous.maxCommute === current.maxCommute &&
          previous.totalMinutes <= current.totalMinutes);
      assert.ok(ordered, `${scenario.label} rank order`);
    }
  }
});

test('overlap finder respects region filters and supports at most three commuters', () => {
  const result = evaluateCommuteOverlap({
    commuters: [
      { hubId: 'nus', maxMinutes: 45 },
      { hubId: 'cbd', maxMinutes: 45 },
      { hubId: 'ntu', maxMinutes: 60 },
      { hubId: 'smu', maxMinutes: 5 },
    ],
    roomType: 'condoCommon',
    maxRent: 5000,
    region: 'west',
  });

  assert.equal(result.params.commuters.length, 3);
  assert.ok(result.matches.length > 0);
  assert.ok(result.matches.every((match) => match.station.region === 'west'));
  assert.ok(result.matches.every((match) => match.commutes.length === 3));
});

test('overlap finder returns transparent near-matches when strict filters have no results', () => {
  const result = evaluateCommuteOverlap({
    commuters: [{ hubId: 'nus', maxMinutes: 10 }],
    roomType: 'hdbCommon',
    maxRent: 300,
    region: 'all',
  });

  assert.equal(result.strictCount, 0);
  assert.equal(result.strictMatches.length, 0);
  assert.equal(result.usedNearMatches, true);
  assert.equal(result.matches.length, 8);
  assert.equal(result.matches[0].stationId, 'kent-ridge');
  assert.equal(result.matches[0].matchType, 'near');
  assert.ok(result.matches[0].overMinutes > 0 || result.matches[0].budgetShortfall > 0);
  assert.ok(result.matches[0].budgetShortfall > 0);
  assert.ok(result.matches.every((match) => match.softScore >= result.matches[0].softScore));
});

test('overlap finder returns a safe empty result for invalid or empty inputs', () => {
  const empty = evaluateCommuteOverlap({ commuters: [], roomType: 'not-a-room', maxRent: 'x' });
  assert.deepEqual(empty.matches, []);
  assert.equal(empty.strictCount, 0);
  assert.equal(empty.usedNearMatches, false);
  assert.equal(empty.params.roomType, 'hdbCommon');
  assert.equal(empty.params.maxRent, 1300);
});

test('fair-rent status, midpoint, range, and percentage difference match the +/-10% rule', () => {
  const station = { rents: { hdbCommon: { low: 1000, high: 1400 } } };

  const below = evaluateFairRent(station, 'hdbCommon', 1000);
  assert.equal(below.valid, true);
  assert.equal(below.status, 'below');
  assert.equal(below.midpoint, 1200);
  assert.deepEqual(below.range, { low: 1000, high: 1400 });
  assert.ok(Math.abs(below.pctDiff - (-16.666666666666664)) < 1e-12);
  assert.equal(below.fairLow, 1080);
  assert.equal(below.fairHigh, 1320);

  const fairLowEdge = evaluateFairRent(station, 'hdbCommon', 1080);
  const fair = evaluateFairRent(station, 'hdbCommon', 1200);
  const fairHighEdge = evaluateFairRent(station, 'hdbCommon', 1320);
  assert.equal(fairLowEdge.status, 'fair');
  assert.equal(fair.status, 'fair');
  assert.equal(fair.pctDiff, 0);
  assert.equal(fairHighEdge.status, 'fair');

  const high = evaluateFairRent(station, 'hdbCommon', 1500);
  assert.equal(high.status, 'high');
  assert.equal(high.pctDiff, 25);
});

test('fair-rent rejects invalid station, room, and quote inputs safely', () => {
  const station = { rents: { hdbCommon: { low: 1000, high: 1400 } } };

  for (const result of [
    evaluateFairRent(null, 'hdbCommon', 1200),
    evaluateFairRent(station, 'missing', 1200),
    evaluateFairRent(station, 'hdbCommon', 0),
    evaluateFairRent(station, 'hdbCommon', -1),
    evaluateFairRent(station, 'hdbCommon', 'not-a-number'),
    evaluateFairRent({ rents: { hdbCommon: { low: 1500, high: 1000 } } }, 'hdbCommon', 1200),
  ]) {
    assert.equal(result.valid, false);
    assert.equal(result.status, null);
    assert.equal(result.midpoint, null);
    assert.equal(result.pctDiff, null);
  }
});

test('true-cost and stamp-duty calculations match the stated formulas exactly', () => {
  const cost = calculateTrueCost({
    baseRent: 1250,
    utilities: 80,
    wifi: 40,
    airconAmortization: 60,
    transport: 120,
    leaseMonths: 12,
    depositMonths: 1,
  });

  assert.equal(cost.valid, true);
  assert.equal(cost.annualizedRent, 15000);
  assert.equal(cost.stampDuty, Math.round(15000 * 0.004 * (12 / 12)));
  assert.equal(cost.stampDuty, 60);
  assert.equal(cost.monthlyRecurring, 1550);
  assert.equal(cost.monthlyStampDuty, 5);
  assert.equal(cost.monthlyAmortizedTotal, 1555);
  assert.equal(cost.deposit, 1250);
  assert.equal(cost.firstMonthRent, 1250);
  assert.equal(cost.upfrontCash, 1250 + 1250 + 60);
  assert.equal(cost.recommendedGrossIncome, Math.ceil(1555 / 0.3));
  assert.equal(cost.recommendedGrossIncome, 5184);
});

test('stamp duty and amortization scale correctly with lease length', () => {
  const cost = calculateTrueCost({
    baseRent: 1250,
    utilities: 80,
    wifi: 40,
    airconAmortization: 60,
    transport: 120,
    leaseMonths: 24,
    depositMonths: 2,
  });

  assert.equal(cost.stampDuty, Math.round(1250 * 12 * 0.004 * (24 / 12)));
  assert.equal(cost.stampDuty, 120);
  assert.equal(cost.monthlyStampDuty, 5);
  assert.equal(cost.monthlyAmortizedTotal, 1555);
  assert.equal(cost.deposit, 2500);
  assert.equal(cost.upfrontCash, 1250 + 2500 + 120);
});

test('true-cost handles missing, non-numeric, and out-of-range inputs safely', () => {
  const defaulted = calculateTrueCost();
  assert.equal(defaulted.valid, false);
  assert.equal(defaulted.baseRent, 0);
  assert.equal(defaulted.stampDuty, 0);
  assert.equal(defaulted.monthlyAmortizedTotal, 300);
  assert.equal(defaulted.upfrontCash, 0);
  assert.ok(Number.isFinite(defaulted.recommendedGrossIncome));

  const coerced = calculateTrueCost({
    baseRent: 'not-a-number',
    utilities: Number.NaN,
    wifi: -999,
    airconAmortization: 99999,
    transport: '250',
    leaseMonths: 999,
    depositMonths: -4,
  });
  assert.equal(coerced.baseRent, 0);
  assert.equal(coerced.utilities, 80);
  assert.equal(coerced.wifi, 0);
  assert.equal(coerced.airconAmortization, 1000);
  assert.equal(coerced.transport, 250);
  assert.equal(coerced.leaseMonths, 48);
  assert.equal(coerced.depositMonths, 0);
  assert.equal(Object.values(coerced).some((value) => Number.isNaN(value)), false);
});

test('external links use allowlisted HTTPS hosts and safely encode user-controlled station text', () => {
  const station = stations.find((item) => item.id === 'queenstown');
  const payload = '<script>alert("x")</script> & station=\'broken\'';
  const links = buildExternalLinks({
    station,
    stationName: payload,
    stationNameZh: payload,
    roomType: 'hdbCommon',
    budget: 1300,
  });

  const expectedHosts = {
    propertyGuru: 'www.propertyguru.com.sg',
    ninetyNine: 'www.99.co',
    carousell: 'www.carousell.sg',
    hdbStats: 'www.hdb.gov.sg',
    uraStats: 'www.ura.gov.sg',
  };

  for (const [key, hostname] of Object.entries(expectedHosts)) {
    const parsed = new URL(links[key]);
    assert.equal(parsed.protocol, 'https:', key);
    assert.equal(parsed.hostname, hostname, key);
    assert.equal(links[key].includes('<'), false, key);
    assert.equal(links[key].includes('>'), false, key);
    assert.equal(links[key].includes('"'), false, key);
    assert.equal(/\p{Cc}/u.test(links[key]), false, key);
  }

  assert.equal(new URL(links.propertyGuru).searchParams.get('maxprice'), '1300');
  assert.match(new URL(links.propertyGuru).searchParams.get('freetext'), /HDB common room Queenstown/);
  assert.equal(new URL(links.ninetyNine).searchParams.get('rental_type'), 'room');
  assert.equal(links.context.stationName.en, 'Queenstown');
  assert.equal(typeof links.xiaohongshu.zh, 'string');
  assert.equal(typeof links.xiaohongshu.en, 'string');
  assert.match(links.xiaohongshu.en, /Queenstown/);

  const malicious = buildExternalLinks({
    stationName: payload,
    stationNameZh: payload,
    roomType: 'javascript:alert(1)',
    budget: '999999999',
  });
  assert.equal(new URL(malicious.propertyGuru).searchParams.get('maxprice'), '50000');
  assert.equal(new URL(malicious.propertyGuru).protocol, 'https:');
  assert.doesNotMatch(malicious.propertyGuru.toLowerCase(), /javascript:|data:/);
  assert.equal(malicious.context.roomType, 'hdbCommon');
});

test('shareable query state roundtrips cleanly with three commuters and every cost field', () => {
  const state = {
    version: 999,
    lang: 'zh',
    commuters: [
      { hubId: 'nus', maxMinutes: 32 },
      { hubId: 'cbd', maxMinutes: 41 },
      { hubId: 'ntu', maxMinutes: 55 },
    ],
    roomType: 'condo1BR',
    maxRent: 2800,
    region: 'west',
    selectedStationId: 'buona-vista',
    quotedRent: 2650,
    utilities: 95,
    wifi: 45,
    airconAmortization: 70,
    transport: 135,
    leaseMonths: 24,
    depositMonths: 2,
  };

  const query = encodeStateToQuery(state);
  assert.equal(query.startsWith('?'), false);
  const decoded = decodeStateFromQuery(`?${query}`, hubIds, ROOM_TYPES);
  assert.deepEqual(decoded, { ...state, version: 1 });
  assert.equal(decodeStateFromQuery(query, hubIds, ROOM_TYPES).lang, 'zh');
  assert.deepEqual(DEFAULT_SHARE_STATE.commuters, [
    { hubId: 'nus', maxMinutes: 35 },
    { hubId: 'cbd', maxMinutes: 35 },
  ]);
});

test('query decoder ignores invalid values, clamps numbers, deduplicates hubs, and keeps three max', () => {
  const query =
    '?lang=fr&c=nus:35,bogus:20,cbd:999999,nus:10,ntu:abc,smu:0,' +
    'one-north:120&rt=evil&budget=-50&region=mars&sel=%3Cscript%3E&' +
    'rent=abc&u=-4&w=99999&a=12.6&t=NaN&lease=999&dep=99';
  const decoded = decodeStateFromQuery(query, hubIds, ROOM_TYPES);

  assert.equal(decoded.lang, 'en');
  assert.deepEqual(decoded.commuters, [
    { hubId: 'nus', maxMinutes: 35 },
    { hubId: 'cbd', maxMinutes: 180 },
    { hubId: 'ntu', maxMinutes: 35 },
  ]);
  assert.equal(decoded.roomType, 'hdbCommon');
  assert.equal(decoded.maxRent, 300);
  assert.equal(decoded.region, 'all');
  assert.equal(decoded.selectedStationId, DEFAULT_SHARE_STATE.selectedStationId);
  assert.equal(decoded.quotedRent, 1250);
  assert.equal(decoded.utilities, 0);
  assert.equal(decoded.wifi, 500);
  assert.equal(decoded.airconAmortization, 13);
  assert.equal(decoded.transport, 120);
  assert.equal(decoded.leaseMonths, 48);
  assert.equal(decoded.depositMonths, 3);

  const malformed = decodeStateFromQuery(Symbol('not-a-query'), hubIds, ROOM_TYPES);
  assert.deepEqual(malformed, { ...DEFAULT_SHARE_STATE });
});

test('legacy guide query opens one commuter at the requested hub and limit', () => {
  for (const [hub, max] of [
    ['nus', 35],
    ['ntu', 40],
    ['smu', 35],
    ['cbd', 35],
  ]) {
    const state = decodeStateFromQuery(`?hub=${hub}&max=${max}`, hubIds, ROOM_TYPES);
    assert.deepEqual(state.commuters, [{ hubId: hub, maxMinutes: max }]);
    assert.equal(state.roomType, DEFAULT_SHARE_STATE.roomType);
    assert.equal(state.maxRent, DEFAULT_SHARE_STATE.maxRent);
  }
});

test('bilingual dictionaries have matching keys and checklist data is complete', () => {
  assert.deepEqual(Object.keys(i18n.zh).sort(), Object.keys(i18n.en).sort());
  assert.equal(translate('zh', 'brand.name'), 'SG Rent Compass');
  assert.equal(translate('zh', 'room.hdbCommon', { unused: true }).length > 0, true);
  assert.equal(translate('en', 'missing.key'), 'missing.key');

  assert.equal(checklistCategories.length, 4);
  assert.equal(checklistItemIds.length, 20);
  assert.equal(new Set(checklistItemIds).size, 20);
  for (const category of checklistCategories) {
    assert.ok(category.title.en && category.title.zh);
    assert.ok(category.intro.en && category.intro.zh);
    for (const item of category.items) {
      assert.ok(item.title.en && item.title.zh);
      assert.ok(item.detail.en && item.detail.zh);
      assert.ok(['critical', 'watch'].includes(item.severity));
    }
  }
});
