import { NETWORK, ROOM_TYPES, REGIONS } from '../data/mrt.js';

const STATE_SEPARATOR = '\u0000';

const toFiniteNumber = (value, fallback) => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const stateKey = (stationId, line) => `${stationId}${STATE_SEPARATOR}${line ?? ''}`;

class MinHeap {
  constructor() {
    this.items = [];
  }

  push(item) {
    const items = this.items;
    items.push(item);
    let index = items.length - 1;

    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.compare(items[parent], item) <= 0) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = item;
  }

  pop() {
    const items = this.items;
    if (items.length === 0) return undefined;
    const root = items[0];
    const last = items.pop();
    if (items.length === 0) return root;

    items[0] = last;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      let smallest = index;
      if (left < items.length && this.compare(items[left], items[smallest]) < 0) {
        smallest = left;
      }
      if (right < items.length && this.compare(items[right], items[smallest]) < 0) {
        smallest = right;
      }
      if (smallest === index) break;
      [items[index], items[smallest]] = [items[smallest], items[index]];
      index = smallest;
    }
    return root;
  }

  compare(a, b) {
    return (
      a.distance - b.distance ||
      a.transfers - b.transfers ||
      a.key.localeCompare(b.key)
    );
  }

  get size() {
    return this.items.length;
  }
}

/**
 * Build an undirected adjacency map from station records and line edges.
 */
export function buildGraph(stations, edges) {
  if (!Array.isArray(stations) || !Array.isArray(edges)) {
    throw new TypeError('buildGraph expects station and edge arrays');
  }

  const graph = new Map();
  for (const station of stations) {
    if (!station || typeof station.id !== 'string' || !station.id) {
      throw new TypeError('Every station needs a non-empty string id');
    }
    if (graph.has(station.id)) {
      throw new Error(`Duplicate station id: ${station.id}`);
    }
    graph.set(station.id, { station, edges: [] });
  }

  for (const edge of edges) {
    if (
      !edge ||
      !graph.has(edge.from) ||
      !graph.has(edge.to) ||
      typeof edge.line !== 'string' ||
      !edge.line ||
      !Number.isFinite(edge.minutes) ||
      edge.minutes <= 0
    ) {
      throw new TypeError('Every edge needs valid endpoints, a line, and positive minutes');
    }
    graph.get(edge.from).edges.push({
      to: edge.to,
      line: edge.line,
      minutes: edge.minutes,
    });
    graph.get(edge.to).edges.push({
      to: edge.from,
      line: edge.line,
      minutes: edge.minutes,
    });
  }

  for (const node of graph.values()) {
    node.edges.sort((a, b) => a.line.localeCompare(b.line) || a.to.localeCompare(b.to));
  }

  return graph;
}

/**
 * Transfer-aware Dijkstra search.
 *
 * The queue state is (station, current line), because arriving at the same
 * interchange on a different line can produce a different onward transfer cost.
 *
 * @returns {Map<string, {
 *   stationId: string,
 *   totalMinutes: number,
 *   rideMinutes: number,
 *   transferPenaltyMinutes: number,
 *   transfers: number,
 *   path: string[],
 *   segments: Array<{line: string, from: string, to: string, stations: string[], minutes: number}>
 * }>}
 */
export function computeShortestPaths(graph, startStationId, transferPenaltyMin = 4) {
  if (!(graph instanceof Map)) {
    throw new TypeError('computeShortestPaths expects a graph Map');
  }
  if (!graph.has(startStationId)) {
    throw new RangeError(`Unknown start station: ${startStationId}`);
  }

  const penalty =
    Number.isFinite(transferPenaltyMin) && transferPenaltyMin >= 0
      ? transferPenaltyMin
      : 4;
  const startKey = stateKey(startStationId, null);
  const best = new Map([
    [
      startKey,
      {
        key: startKey,
        stationId: startStationId,
        line: null,
        distance: 0,
        rideMinutes: 0,
        transfers: 0,
      },
    ],
  ]);
  const parent = new Map();
  const queue = new MinHeap();
  queue.push(best.get(startKey));

  while (queue.size > 0) {
    const current = queue.pop();
    const known = best.get(current.key);
    if (!known || known.distance !== current.distance || known.transfers !== current.transfers) {
      continue;
    }

    const node = graph.get(current.stationId);
    for (const edge of node.edges) {
      const switching = current.line !== null && current.line !== edge.line;
      const transferCount = current.transfers + (switching ? 1 : 0);
      const distance = current.distance + edge.minutes + (switching ? penalty : 0);
      const nextKey = stateKey(edge.to, edge.line);
      const previous = best.get(nextKey);
      const isBetter =
        !previous ||
        distance < previous.distance ||
        (distance === previous.distance && transferCount < previous.transfers);

      if (!isBetter) continue;

      const next = {
        key: nextKey,
        stationId: edge.to,
        line: edge.line,
        distance,
        rideMinutes: current.rideMinutes + edge.minutes,
        transfers: transferCount,
      };
      best.set(nextKey, next);
      parent.set(nextKey, {
        previousKey: current.key,
        from: current.stationId,
        to: edge.to,
        line: edge.line,
        minutes: edge.minutes,
      });
      queue.push(next);
    }
  }

  const bestForStation = new Map();
  for (const state of best.values()) {
    const previous = bestForStation.get(state.stationId);
    const isBetter =
      !previous ||
      state.distance < previous.distance ||
      (state.distance === previous.distance && state.transfers < previous.transfers) ||
      (state.distance === previous.distance &&
        state.transfers === previous.transfers &&
        state.key.localeCompare(previous.key) < 0);
    if (isBetter) bestForStation.set(state.stationId, state);
  }

  const results = new Map();
  for (const [stationId, state] of bestForStation) {
    const steps = [];
    let cursor = state.key;
    while (parent.has(cursor)) {
      const step = parent.get(cursor);
      steps.push(step);
      cursor = step.previousKey;
    }
    steps.reverse();

    const path = [startStationId];
    const segments = [];
    for (const step of steps) {
      path.push(step.to);
      const last = segments.at(-1);
      if (last && last.line === step.line) {
        last.to = step.to;
        last.stations.push(step.to);
        last.minutes += step.minutes;
      } else {
        segments.push({
          line: step.line,
          from: step.from,
          to: step.to,
          stations: [step.from, step.to],
          minutes: step.minutes,
        });
      }
    }

    results.set(stationId, {
      stationId,
      totalMinutes: state.distance,
      rideMinutes: state.rideMinutes,
      transferPenaltyMinutes: state.transfers * penalty,
      transfers: state.transfers,
      path,
      segments,
    });
  }

  return results;
}

const getRankedEntry = (station, commuters, pathsByHub, maxRent, roomType) => {
  const rentRange = station.rents[roomType];
  const commutes = commuters.map((commuter) => {
    const path = pathsByHub.get(commuter.hub.stationId).get(station.id);
    const mrtMinutes = path ? path.totalMinutes : Number.POSITIVE_INFINITY;
    const minutes = mrtMinutes + commuter.hub.accessMinutes;
    return {
      hubId: commuter.hub.id,
      hubName: commuter.hub.name,
      hubShortName: commuter.hub.shortName,
      stationId: commuter.hub.stationId,
      accessMinutes: commuter.hub.accessMinutes,
      mrtMinutes,
      transferMinutes: path?.transferPenaltyMinutes ?? 0,
      transfers: path?.transfers ?? 0,
      minutes,
      maxMinutes: commuter.maxMinutes,
      within: minutes <= commuter.maxMinutes,
      overMinutes: Math.max(0, minutes - commuter.maxMinutes),
      segments: path?.segments ?? [],
    };
  });

  const totalMinutes = commutes.reduce((sum, item) => sum + item.minutes, 0);
  const maxCommute = Math.max(...commutes.map((item) => item.minutes));
  const overMinutes = commutes.reduce((sum, item) => sum + item.overMinutes, 0);
  const budgetShortfall = Math.max(0, rentRange.low - maxRent);
  const budgetHeadroom = Math.max(0, maxRent - rentRange.low);
  const rentMid = (rentRange.low + rentRange.high) / 2;
  const withinCount = commutes.filter((item) => item.within).length;
  const isStrict = overMinutes === 0 && budgetShortfall === 0;
  const softScore =
    overMinutes * 12 +
    budgetShortfall * 0.08 +
    maxCommute * 0.15 +
    rentMid * 0.002;

  return {
    stationId: station.id,
    station,
    commutes,
    totalMinutes,
    averageMinutes: totalMinutes / commutes.length,
    maxCommute,
    overMinutes,
    withinCount,
    rentRange,
    rentMid,
    budgetLow: rentRange.low,
    budgetHigh: rentRange.high,
    budgetHeadroom,
    budgetShortfall,
    isStrict,
    softScore,
  };
};

const strictCompare = (a, b) =>
  a.maxCommute - b.maxCommute ||
  a.totalMinutes - b.totalMinutes ||
  a.rentMid - b.rentMid ||
  a.stationId.localeCompare(b.stationId);

const nearCompare = (a, b) =>
  a.softScore - b.softScore ||
  a.overMinutes - b.overMinutes ||
  a.budgetShortfall - b.budgetShortfall ||
  a.maxCommute - b.maxCommute ||
  a.stationId.localeCompare(b.stationId);

/**
 * Evaluate every curated station for 1-3 commuters.
 *
 * Strict matches satisfy every commute limit, the room budget, and the region
 * filter. If none exist, the best region-compatible near-matches are returned
 * as `matches` while `usedNearMatches` is true.
 */
export function evaluateCommuteOverlap(params = {}, network = NETWORK) {
  const stations = Array.isArray(network?.stations) ? network.stations : [];
  const edges = Array.isArray(network?.edges) ? network.edges : [];
  const hubs = Array.isArray(network?.hubs) ? network.hubs : [];
  const hubMap = new Map(hubs.map((hub) => [hub.id, hub]));
  const roomType = ROOM_TYPES.includes(params.roomType) ? params.roomType : 'hdbCommon';
  const region = REGIONS.includes(params.region) ? params.region : 'all';
  const maxRent = Math.round(clamp(toFiniteNumber(params.maxRent, 1300), 300, 50000));

  const commuters = [];
  for (const item of Array.isArray(params.commuters) ? params.commuters.slice(0, 3) : []) {
    const hub = hubMap.get(item?.hubId);
    if (!hub) continue;
    const fallback = hub.defaultMaxMinutes ?? 35;
    const maxMinutes = Math.round(
      clamp(toFiniteNumber(item.maxMinutes, fallback), 5, 180),
    );
    commuters.push({ hub, maxMinutes });
  }

  if (commuters.length === 0 || stations.length === 0) {
    return {
      matches: [],
      strictMatches: [],
      nearMatches: [],
      strictCount: 0,
      nearCount: 0,
      usedNearMatches: false,
      totalStations: 0,
      params: { commuters: [], roomType, maxRent, region },
    };
  }

  const graph = buildGraph(stations, edges);
  const pathsByHub = new Map();
  for (const { hub } of commuters) {
    if (!pathsByHub.has(hub.stationId) && graph.has(hub.stationId)) {
      pathsByHub.set(hub.stationId, computeShortestPaths(graph, hub.stationId, 4));
    }
  }

  const regionStations = stations.filter(
    (station) => region === 'all' || station.region === region,
  );
  const evaluated = regionStations
    .filter((station) => station.rents && station.rents[roomType])
    .map((station) => getRankedEntry(station, commuters, pathsByHub, maxRent, roomType))
    .filter((entry) => entry.commutes.every((commute) => Number.isFinite(commute.minutes)));

  const strict = evaluated.filter((entry) => entry.isStrict).sort(strictCompare);
  const near = evaluated
    .filter((entry) => !entry.isStrict)
    .sort(nearCompare);
  const strictMatches = strict.slice(0, 8).map((entry, index) => ({
    ...entry,
    rank: index + 1,
    matchType: 'strict',
  }));
  const nearMatches = near.slice(0, 8).map((entry, index) => ({
    ...entry,
    rank: index + 1,
    matchType: 'near',
  }));
  const usedNearMatches = strictMatches.length === 0;

  return {
    matches: usedNearMatches ? nearMatches : strictMatches,
    strictMatches,
    nearMatches,
    strictCount: strict.length,
    nearCount: near.length,
    usedNearMatches,
    totalStations: evaluated.length,
    params: {
      commuters: commuters.map(({ hub, maxMinutes }) => ({
        hubId: hub.id,
        maxMinutes,
      })),
      roomType,
      maxRent,
      region,
    },
  };
}
