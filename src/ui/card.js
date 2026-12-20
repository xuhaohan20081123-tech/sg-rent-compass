import { LINE_META, stationById } from '../data/mrt.js';
import { translate } from '../data/i18n.js';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1440;

const FONT_STACK =
  '"Avenir Next", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const COLORS = Object.freeze({
  canvas: '#F3F6F8',
  paper: '#FFFFFF',
  ink: '#0F172A',
  muted: '#526173',
  border: '#D8E1E8',
  teal: '#0F766E',
  tealPale: '#E7F4F1',
  amber: '#B45309',
  amberPale: '#FFF4DE',
  slatePale: '#EDF2F6',
});

const font = (weight, size) => `${weight} ${size}px ${FONT_STACK}`;
const currency = (value) => `S$${Math.round(value).toLocaleString('en-SG')}`;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const roundRectPath = (ctx, x, y, width, height, radius) => {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
};

const fillRoundRect = (ctx, x, y, width, height, radius, fill, stroke = null) => {
  roundRectPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
};

const fitText = (ctx, value, maxWidth) => {
  const text = String(value ?? '');
  if (ctx.measureText(text).width <= maxWidth) return text;
  const characters = Array.from(text);
  while (characters.length > 1) {
    characters.pop();
    const candidate = `${characters.join('').trimEnd()}…`;
    if (ctx.measureText(candidate).width <= maxWidth) return candidate;
  }
  return '…';
};

const wrapText = (ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) => {
  const words = String(text).split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines) {
    const consumed = lines.join(' ');
    if (consumed.length < String(text).length) {
      lines[maxLines - 1] = fitText(ctx, `${lines[maxLines - 1]}…`, maxWidth);
    }
  }
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
};

const drawBrandMark = (ctx, x, y) => {
  fillRoundRect(ctx, x, y, 62, 62, 16, COLORS.teal);
  ctx.save();
  ctx.translate(x + 31, y + 31);
  ctx.strokeStyle = '#FFFFFF';
  ctx.fillStyle = '#FFFFFF';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-9, 8);
  ctx.lineTo(8, -10);
  ctx.lineTo(4, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

/**
 * Render a crisp 1080 x 1440 (3:4) summary card to an HTMLCanvasElement.
 */
export function renderSummaryCard(canvas, options = {}) {
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new TypeError('renderSummaryCard expects an HTMLCanvasElement');
  }

  const {
    state,
    language = 'en',
    hubs = [],
    matches = [],
    usedNearMatches = false,
  } = options;
  if (!state) throw new TypeError('renderSummaryCard requires state');

  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable');
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = COLORS.canvas;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Header
  drawBrandMark(ctx, 64, 58);
  ctx.fillStyle = COLORS.ink;
  ctx.font = font(800, 29);
  ctx.fillText(translate(language, 'brand.name'), 145, 86);
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(500, 16);
  ctx.fillText(translate(language, 'brand.tagline'), 145, 114);

  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(700, 14);
  ctx.fillText('3:4  ·  1080 × 1440', CARD_WIDTH - 64, 90);
  ctx.textAlign = 'left';

  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(64, 156);
  ctx.lineTo(CARD_WIDTH - 64, 156);
  ctx.stroke();

  // Title block
  ctx.fillStyle = COLORS.teal;
  ctx.font = font(800, 15);
  ctx.fillText(translate(language, 'card.eyebrow'), 64, 199);

  ctx.fillStyle = COLORS.ink;
  ctx.font = font(800, language === 'zh' ? 58 : 58);
  ctx.fillText(fitText(ctx, translate(language, 'card.title'), 912), 64, 270);

  const roomLabel = translate(language, `room.${state.roomType}`);
  const budgetLabel = `${translate(language, 'card.budget')} ${currency(state.maxRent)}`;
  ctx.font = font(700, 19);
  const roomWidth = ctx.measureText(roomLabel).width + 34;
  fillRoundRect(ctx, 64, 300, roomWidth, 42, 12, COLORS.paper, COLORS.border);
  ctx.fillStyle = COLORS.ink;
  ctx.fillText(roomLabel, 81, 328);

  ctx.font = font(700, 19);
  const budgetWidth = ctx.measureText(budgetLabel).width + 34;
  fillRoundRect(ctx, 80 + roomWidth, 300, budgetWidth, 42, 12, COLORS.tealPale, '#B8DCD7');
  ctx.fillStyle = COLORS.teal;
  ctx.fillText(budgetLabel, 97 + roomWidth, 328);

  // Commuter hub strip
  fillRoundRect(ctx, 64, 372, 952, 164, 24, COLORS.paper, COLORS.border);
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(800, 14);
  ctx.fillText(translate(language, 'card.commuters').toUpperCase(), 92, 407);

  const activeHubs = state.commuters
    .map((item) => ({
      ...item,
      hub: hubs.find((hub) => hub.id === item.hubId),
    }))
    .filter((item) => item.hub);
  const hubGap = 18;
  const hubWidth = (952 - 56 - hubGap * Math.max(0, activeHubs.length - 1)) /
    Math.max(1, activeHubs.length);
  activeHubs.forEach((item, index) => {
    const x = 92 + index * (hubWidth + hubGap);
    const y = 431;
    fillRoundRect(ctx, x, y, hubWidth, 76, 16, index === 0 ? COLORS.tealPale : COLORS.slatePale);

    ctx.fillStyle = index === 0 ? COLORS.teal : COLORS.ink;
    ctx.font = font(800, 19);
    ctx.textAlign = 'center';
    ctx.fillText(String(index + 1), x + 27, y + 45);
    ctx.textAlign = 'left';

    ctx.fillStyle = COLORS.ink;
    ctx.font = font(800, 21);
    const hubName = item.hub.shortName?.[language] ?? item.hub.shortName?.en ?? item.hub.id;
    ctx.fillText(fitText(ctx, hubName, hubWidth - 94), x + 52, y + 32);
    ctx.fillStyle = COLORS.muted;
    ctx.font = font(600, 14);
    ctx.fillText(
      `≤ ${translate(language, 'common.minLong', { minutes: item.maxMinutes })}`,
      x + 52,
      y + 57,
    );
  });

  // Shortlist heading
  ctx.fillStyle = COLORS.ink;
  ctx.font = font(800, 30);
  ctx.fillText(translate(language, 'card.shortlist'), 64, 591);
  ctx.font = font(800, 14);
  const modeLabel = translate(
    language,
    usedNearMatches ? 'card.nearFallback' : 'card.strictShortlist',
  );
  const modeWidth = ctx.measureText(modeLabel).width + 28;
  fillRoundRect(
    ctx,
    CARD_WIDTH - 64 - modeWidth,
    562,
    modeWidth,
    36,
    10,
    usedNearMatches ? COLORS.amberPale : COLORS.tealPale,
  );
  ctx.fillStyle = usedNearMatches ? COLORS.amber : COLORS.teal;
  ctx.fillText(modeLabel, CARD_WIDTH - 64 - modeWidth + 14, 586);

  // Table labels
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(800, 12);
  ctx.fillText('#', 86, 630);
  ctx.fillText(translate(language, 'card.station').toUpperCase(), 140, 630);
  ctx.fillText(translate(language, 'card.commute').toUpperCase(), 545, 630);
  ctx.textAlign = 'right';
  ctx.fillText(translate(language, 'card.rent').toUpperCase(), CARD_WIDTH - 86, 630);
  ctx.textAlign = 'left';

  const topMatches = matches.slice(0, 5);
  const rowTop = 648;
  const rowHeight = 96;
  const rowGap = 8;

  topMatches.forEach((match, index) => {
    const y = rowTop + index * (rowHeight + rowGap);
    const station = match.station ?? stationById[match.stationId];
    const stationName = station?.name?.[language] ?? station?.name?.en ?? match.stationId;
    const alternateName =
      station?.name?.[language === 'zh' ? 'en' : 'zh'] ?? '';
    const rowFill = index === 0 ? '#F0F9F7' : COLORS.paper;
    const rowStroke = index === 0 ? '#B8DCD7' : COLORS.border;
    fillRoundRect(ctx, 64, y, 952, rowHeight, 18, rowFill, rowStroke);

    const primaryLine = station?.lines?.[0];
    ctx.fillStyle = LINE_META[primaryLine]?.color ?? COLORS.teal;
    fillRoundRect(ctx, 64, y + 16, 6, rowHeight - 32, 3, ctx.fillStyle);

    ctx.beginPath();
    ctx.arc(104, y + rowHeight / 2, 20, 0, Math.PI * 2);
    ctx.fillStyle = index === 0 ? COLORS.teal : COLORS.ink;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = font(800, 17);
    ctx.textAlign = 'center';
    ctx.fillText(String(match.rank ?? index + 1), 104, y + rowHeight / 2 + 6);
    ctx.textAlign = 'left';

    ctx.fillStyle = COLORS.ink;
    ctx.font = font(800, 25);
    ctx.fillText(fitText(ctx, stationName, 355), 140, y + 42);
    ctx.fillStyle = COLORS.muted;
    ctx.font = font(500, 14);
    ctx.fillText(fitText(ctx, alternateName, 355), 140, y + 68);

    const commutes = Array.isArray(match.commutes) ? match.commutes.slice(0, 3) : [];
    const chipGap = 7;
    const available = 268;
    const chipWidth = (available - chipGap * Math.max(0, commutes.length - 1)) /
      Math.max(1, commutes.length);
    commutes.forEach((commute, commuteIndex) => {
      const chipX = 532 + commuteIndex * (chipWidth + chipGap);
      const chipY = y + 20;
      fillRoundRect(ctx, chipX, chipY, chipWidth, 56, 12, COLORS.slatePale);
      ctx.fillStyle = COLORS.muted;
      ctx.font = font(800, 10);
      const hubShort =
        commute.hubShortName?.[language] ?? commute.hubShortName?.en ?? commute.hubId;
      ctx.fillText(fitText(ctx, String(hubShort).toUpperCase(), chipWidth - 14), chipX + 8, chipY + 19);
      ctx.fillStyle = commute.within === false ? COLORS.amber : COLORS.ink;
      ctx.font = font(800, 18);
      ctx.fillText(
        translate(language, 'common.minShort', { minutes: Math.round(commute.minutes) }),
        chipX + 8,
        chipY + 43,
      );
    });

    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.ink;
    ctx.font = font(800, 22);
    const range = match.rentRange;
    ctx.fillText(
      range ? `${currency(range.low)}–${Math.round(range.high).toLocaleString('en-SG')}` : '—',
      CARD_WIDTH - 86,
      y + 46,
    );
    ctx.fillStyle = COLORS.muted;
    ctx.font = font(600, 12);
    ctx.fillText(translate(language, 'cost.perMonth'), CARD_WIDTH - 86, y + 68);
    ctx.textAlign = 'left';
  });

  if (topMatches.length === 0) {
    fillRoundRect(ctx, 64, rowTop, 952, rowHeight, 18, COLORS.paper, COLORS.border);
    ctx.fillStyle = COLORS.muted;
    ctx.font = font(600, 19);
    ctx.fillText(translate(language, 'results.none'), 92, rowTop + 56);
  }

  // Footer
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(64, 1208);
  ctx.lineTo(CARD_WIDTH - 64, 1208);
  ctx.stroke();

  ctx.fillStyle = COLORS.muted;
  ctx.font = font(500, 16);
  wrapText(ctx, translate(language, 'card.footnote'), 64, 1247, 952, 25, 2);

  ctx.fillStyle = COLORS.teal;
  ctx.font = font(800, 20);
  ctx.fillText(translate(language, 'card.footer'), 64, 1342);
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(600, 14);
  ctx.textAlign = 'right';
  ctx.fillText(translate(language, 'card.source'), CARD_WIDTH - 64, 1342);
  ctx.textAlign = 'left';

  // Small MRT-line motif
  const lineColors = Object.values(LINE_META).map((line) => line.color);
  lineColors.forEach((color, index) => {
    fillRoundRect(ctx, 64 + index * 52, 1370, 42, 7, 4, color);
  });
  ctx.fillStyle = COLORS.muted;
  ctx.font = font(700, 12);
  ctx.textAlign = 'right';
  ctx.fillText('NS · EW · CC · DT · NE · TE', CARD_WIDTH - 64, 1379);
  ctx.textAlign = 'left';

  return canvas;
}

/**
 * Convert the rendered canvas to a PNG blob.
 */
export function summaryCardToBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      reject(new TypeError('Expected an HTMLCanvasElement'));
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Canvas PNG encoding failed'));
    }, 'image/png');
  });
}

/**
 * Trigger a browser download of the rendered summary card.
 */
export async function downloadSummaryCard(canvas, filename = 'sg-rent-compass-card.png') {
  const blob = await summaryCardToBlob(canvas);
  const safeName = String(filename)
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/-+/g, '-')
    .slice(0, 80) || 'sg-rent-compass-card.png';
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName.endsWith('.png') ? safeName : `${safeName}.png`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return blob;
}
