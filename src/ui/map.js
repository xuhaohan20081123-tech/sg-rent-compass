import { LINE_META, stationById } from '../data/mrt.js';
import { translate } from '../data/i18n.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEWBOX = Object.freeze({ width: 1000, height: 660 });
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const svgEl = (tag, attributes = {}) => {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== null) {
      element.setAttribute(name, String(value));
    }
  }
  return element;
};

const estimateTextWidth = (text, fontSize = 13, weight = 600) => {
  const factor = weight >= 600 ? 1.04 : 0.96;
  let units = 0;
  for (const character of Array.from(String(text))) {
    units += /[\u2e80-\u9fff\uf900-\ufaff]/.test(character) ? 1 : 0.57;
  }
  return Math.ceil(units * fontSize * factor);
};

const appendLabelPill = ({
  layer,
  x,
  y,
  text,
  background,
  color,
  border = 'none',
  fontSize = 13,
  weight = 700,
  pointer = true,
}) => {
  const width = clamp(estimateTextWidth(text, fontSize, weight) + 24, 52, 210);
  const height = fontSize + 16;
  const left = clamp(x - width / 2, 10, VIEWBOX.width - width - 10);
  const top = clamp(y, 10, VIEWBOX.height - height - 10);

  if (pointer) {
    const centerX = clamp(x, left + 12, left + width - 12);
    const above = y < top + height / 2;
    const startY = above ? top + height : top;
    const endY = above ? top + height + 13 : top - 13;
    layer.append(
      svgEl('line', {
        x1: centerX,
        y1: startY,
        x2: centerX,
        y2: endY,
        stroke: background,
        'stroke-width': 2,
        'stroke-linecap': 'round',
      }),
    );
  }

  layer.append(
    svgEl('rect', {
      x: left,
      y: top,
      width,
      height,
      rx: 8,
      fill: background,
      stroke: border,
      'stroke-width': border === 'none' ? 0 : 1.5,
    }),
  );
  const label = svgEl('text', {
    x: left + width / 2,
    y: top + height / 2 + fontSize * 0.34,
    'text-anchor': 'middle',
    fill: color,
    'font-size': fontSize,
    'font-weight': weight,
    'font-family': 'Avenir Next, Segoe UI, PingFang SC, Microsoft YaHei, sans-serif',
    'pointer-events': 'none',
  });
  label.textContent = text;
  layer.append(label);
};

/**
 * Render the self-contained interactive SVG schematic into `container`.
 * All labels are assigned with textContent, and station selection uses a
 * callback with a station id only.
 */
export function renderMrtMap(container, options = {}) {
  if (!(container instanceof Element)) {
    throw new TypeError('renderMrtMap expects a container Element');
  }

  const {
    stations = [],
    edges = [],
    hubs = [],
    activeHubIds = [],
    matches = [],
    selectedStationId = '',
    language = 'en',
    onStationSelect = null,
  } = options;

  const localized = (record) => record?.name?.[language] ?? record?.name?.en ?? record?.id ?? '';
  const activeHubs = activeHubIds
    .map((hubId) => hubs.find((hub) => hub.id === hubId))
    .filter(Boolean);
  const matchById = new Map(matches.map((match, index) => [match.stationId, match.rank ?? index + 1]));
  const activeHubStationIds = new Set(activeHubs.map((hub) => hub.stationId));

  container.replaceChildren();
  const svg = svgEl('svg', {
    viewBox: `0 0 ${VIEWBOX.width} ${VIEWBOX.height}`,
    role: 'img',
    'aria-label': translate(language, 'map.lead'),
    class: 'mrt-map-svg',
    preserveAspectRatio: 'xMidYMid meet',
  });

  svg.append(
    svgEl('rect', {
      x: 1,
      y: 1,
      width: VIEWBOX.width - 2,
      height: VIEWBOX.height - 2,
      rx: 24,
      fill: '#FBFCFD',
      stroke: '#DCE3EA',
      'stroke-width': 2,
    }),
  );

  // A restrained water-coloured edge gives the schematic a Singapore-like frame.
  svg.append(
    svgEl('path', {
      d: 'M 1 590 C 130 545 215 620 355 604 C 490 588 590 626 710 610 C 825 594 920 603 999 574 L 999 659 L 1 659 Z',
      fill: '#EDF6F5',
      'pointer-events': 'none',
    }),
  );

  const edgeLayer = svgEl('g', { 'aria-hidden': 'true' });
  for (const edge of edges) {
    const from = stationById[edge.from];
    const to = stationById[edge.to];
    const meta = LINE_META[edge.line];
    if (!from || !to || !meta) continue;
    edgeLayer.append(
      svgEl('line', {
        x1: from.x,
        y1: from.y,
        x2: to.x,
        y2: to.y,
        stroke: meta.color,
        'stroke-width': 5.2,
        'stroke-linecap': 'round',
        'stroke-opacity': 0.86,
      }),
    );
  }
  svg.append(edgeLayer);

  const compass = svgEl('g', {
    transform: 'translate(932 52)',
    'aria-hidden': 'true',
    opacity: 0.72,
  });
  compass.append(
    svgEl('circle', { r: 21, fill: '#FFFFFF', stroke: '#CBD5E1', 'stroke-width': 1.5 }),
    svgEl('path', { d: 'M 0 -13 L 5 2 L 0 0 L -5 2 Z', fill: '#0F172A' }),
    svgEl('text', {
      x: 0,
      y: -26,
      'text-anchor': 'middle',
      fill: '#334155',
      'font-size': 10,
      'font-weight': 800,
      'font-family': 'Avenir Next, Segoe UI, sans-serif',
    }),
  );
  compass.lastChild.textContent = 'N';
  svg.append(compass);

  const stationLayer = svgEl('g', { 'aria-hidden': 'true' });
  for (const station of stations) {
    const isMatch = matchById.has(station.id);
    const isHub = activeHubStationIds.has(station.id);
    const isSelected = selectedStationId === station.id;

    if (isSelected) {
      stationLayer.append(
        svgEl('circle', {
          cx: station.x,
          cy: station.y,
          r: 17,
          fill: '#FFFFFF',
          stroke: '#D97706',
          'stroke-width': 3.5,
        }),
      );
    }

    stationLayer.append(
      svgEl('circle', {
        cx: station.x,
        cy: station.y,
        r: station.lines.length > 1 ? 5.6 : 4.2,
        fill: isHub ? '#0F172A' : '#FFFFFF',
        stroke: isMatch ? '#0F766E' : '#0F172A',
        'stroke-width': isMatch ? 2.8 : 2,
      }),
    );

    if (isMatch) {
      stationLayer.append(
        svgEl('circle', {
          cx: station.x,
          cy: station.y,
          r: 12.5,
          fill: '#0F766E',
          stroke: '#FFFFFF',
          'stroke-width': 3,
        }),
      );
      const rank = svgEl('text', {
        x: station.x,
        y: station.y + 4.2,
        'text-anchor': 'middle',
        fill: '#FFFFFF',
        'font-size': 11.5,
        'font-weight': 800,
        'font-family': 'Avenir Next, Segoe UI, sans-serif',
      });
      rank.textContent = String(matchById.get(station.id));
      stationLayer.append(rank);
    }
  }
  svg.append(stationLayer);

  const labelLayer = svgEl('g', { 'aria-hidden': 'true' });

  for (const hub of activeHubs) {
    const station = stationById[hub.stationId];
    if (!station) continue;
    const label = hub.shortName?.[language] ?? hub.shortName?.en ?? hub.id;
    const above = station.y >= 72;
    appendLabelPill({
      layer: labelLayer,
      x: station.x,
      y: above ? station.y - 51 : station.y + 23,
      text: label,
      background: '#0F172A',
      color: '#FFFFFF',
      fontSize: 12,
      pointer: false,
    });
  }

  const selectedStation = stationById[selectedStationId];
  if (selectedStation) {
    const text = localized(selectedStation);
    const below = selectedStation.y < VIEWBOX.height - 70;
    appendLabelPill({
      layer: labelLayer,
      x: selectedStation.x,
      y: below ? selectedStation.y + 23 : selectedStation.y - 48,
      text,
      background: '#0F766E',
      color: '#FFFFFF',
      fontSize: 13,
      pointer: false,
    });
  }

  svg.append(labelLayer);

  const hitLayer = svgEl('g', { class: 'mrt-map-hits' });
  const matchByStation = new Map(matches.map((match) => [match.stationId, match]));
  for (const station of stations) {
    const name = localized(station);
    const match = matchByStation.get(station.id);
    const aria = svgEl('circle', {
      cx: station.x,
      cy: station.y,
      r: 15,
      fill: 'transparent',
      tabindex: 0,
      role: 'button',
      'aria-label': match
        ? translate(language, 'map.stationAria', {
            station: name,
            minutes: Math.round(match.maxCommute),
          })
        : name,
      'data-station-id': station.id,
      style: 'cursor:pointer;outline:none',
    });
    const title = svgEl('title');
    title.textContent = match
      ? translate(language, 'map.stationAria', {
          station: name,
          minutes: Math.round(match.maxCommute),
        })
      : name;
    aria.append(title);

    const select = () => {
      if (typeof onStationSelect === 'function') onStationSelect(station.id);
    };
    aria.addEventListener('click', select);
    aria.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        select();
      }
    });
    hitLayer.append(aria);
  }
  svg.append(hitLayer);
  container.append(svg);
}
