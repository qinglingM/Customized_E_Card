import { seasonalArt, escapeMarkup as escape } from './catalog.mjs?v=layout2';
import { layoutState, resizeText } from './calendar-layout.mjs?v=layout2';
import { monthData, numberInRange } from './calendar.mjs?v=layout2';

import { fontMarkup, systemFontStack } from './fonts.mjs?v=layout2';

function font(value, fallback, preferred) {
  return { stack: preferred && value === fallback ? preferred : systemFontStack(value, fallback), markup: fontMarkup(value) };
}

function color(value, fallback) {
  return /^#[\da-f]{6}$/i.test(value) ? value : fallback;
}

function label(x, y, value, size, fill, family, attributes = '', anchor = 'middle') {
  return `<text x="${x}" y="${y}" fill="${fill}" font-family="${family.stack}" ${family.markup} font-size="${size}" text-anchor="${anchor}" ${attributes}>${escape(value)}</text>`;
}

function photoLayer(template, data, id, photo, grid) {
  const { width, height, illustration } = template;
  const full = photo && data.photoPlacement === 'background';
  const box = full ? { x: 0, y: 0, width, height } : illustration;
  const rounding = full ? 0 : illustration.radius ?? 9;
  const zoom = photo ? numberInRange(data.zoom, 100, 220, 100) / 100 : 1;
  const padX = box.width * (zoom - 1) / 2;
  const padY = box.height * (zoom - 1) / 2;
  const x = box.x - padX + numberInRange(data.offsetX, -100, 100, 0) * padX / 100;
  const y = box.y - padY + numberInRange(data.offsetY, -100, 100, 0) * padY / 100;
  const fit = !photo || (data.photoVariant === 'styled' && !full) ? 'meet' : 'slice';
  const source = escape(photo || illustration.src);
  const blur = numberInRange(full ? data.backgroundBlur : data.blur, 0, 12, 0);
  const img = `<image href="${source}" x="${x}" y="${y}" width="${box.width * zoom}" height="${box.height * zoom}" preserveAspectRatio="xMidYMid ${fit}"/>`;
  const blurBehindDates = full && blur > 0;
  const clip = `<clipPath id="${id}-photo"><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="${rounding}"/></clipPath>`;
  const blurFilter = blur ? `<filter id="${id}-blur" x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${blur}" edgeMode="duplicate"/></filter>` : '';
  const area = blurBehindDates ? `<clipPath id="${id}-blur-area"><rect x="${grid.left - 8}" y="${grid.top - 21}" width="${grid.width + 16}" height="${grid.height + 21}" rx="12"/></clipPath>` : '';
  const softened = blur ? `<g filter="url(#${id}-blur)">${img}</g>` : img;
  const pictures = blurBehindDates ? `${img}<g clip-path="url(#${id}-blur-area)">${softened}</g>` : softened;
  return `<defs>${clip}${blurFilter}${area}</defs><g clip-path="url(#${id}-photo)">${pictures}</g>`;
}

function templateArtwork(layout, id) {
  const { width, height, illustration, artwork } = layout;
  const source = `<image href="${escape(illustration.src)}" width="${width}" height="${height}" preserveAspectRatio="none"/>`;
  const base = artwork.swatch
    ? `<svg width="${width}" height="${height}" viewBox="${artwork.swatch.join(' ')}" preserveAspectRatio="none">${source}</svg>`
    : source;
  const patches = (artwork.patches ?? []).map(([x, y, width, height, fill, radius = 0], index) => {
    const gradientId = `${id}-artwork-${index}`;
    const gradient = Array.isArray(fill) ? `<defs><linearGradient id="${gradientId}" x2="0" y2="1">${fill.map((color, stop) => `<stop offset="${stop / (fill.length - 1)}" stop-color="${color}"/>`).join('')}</linearGradient></defs>` : '';
    return `${gradient}<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${gradient ? `url(#${gradientId})` : fill}"/>`;
  }).join('');
  return `<g aria-hidden="true">${base}${patches}</g>`;
}

export function calendarArt(template, data, renderId) {
  const layout = template.annual ? {
    ...template.calendar,
    illustration: { ...template.calendar.illustration, src: seasonalArt[monthData(data).month], x:65,y:46,width:230,height:202 },
    paper: ['#f7f3ea','#fff1eb','#faeee6','#f0f2e5','#ecf5ee','#fff3db','#ecf3f6','#fff0df','#f7eee9','#fbefdc','#eef0e3','#faf2e5'][monthData(data).month],
  } : template.calendar;

  const { width, height, defaults, frame, datePanel, notebook, artwork } = layout;
  const dates = monthData(data);
  const { year, month, columns, cells } = dates;
  const { heading, grid, focus, monthName, headingSize, subheading, subtitleSize, divider, scale,
    headerDX, headerDY, gridX, gridY, headerBounds, gridBounds } = layoutState(template, data, dates);
  const safeId = String(renderId).replace(/[^A-Za-z0-9_-]/g, '-');
  const id = 'calendar-' + safeId;
  const interactive = renderId === 'live';
  const dateLabels = new Map(data.highlights.map(({ date, label }) => [date, label]));
  const monthNumber = String(month + 1).padStart(2, '0');
  const headingColor = color(data.headingColor, defaults.headingColor);
  const gridColor = color(data.gridColor, defaults.gridColor);
  const headerFamily = data.headerStyle === 'handwritten' || data.headerStyle === 'serif';
  const headingFont = font(headerFamily ? defaults.headingFont : data.headingFont, defaults.headingFont, heading.family);
  const gridFont = font(data.gridStyle === 'handwritten' ? defaults.gridFont : data.gridFont, defaults.gridFont, grid.family);
  const headingY = heading.y;
  const grain = numberInRange(data.paperTexture, 0, 100, 0) * 0.0026;
  const useStyled = data.photoPlacement !== 'background' && data.photoVariant === 'styled' && data.styledPhoto;
  const photo = useStyled ? data.styledPhoto : data.photo;
  const fullPhoto = photo && data.photoPlacement === 'background';
  const columnWidth = grid.width / 7;
  const firstRow = grid.firstRow ?? 29;
  const xAt = (column) => (column - 3) * columnWidth;
  const grainLayer = grain ? `<defs><filter id="${id}-paper"><feTurbulence type="fractalNoise" baseFrequency=".75 .45" numOctaves="3" seed="17" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter></defs><rect width="${width}" height="${height}" filter="url(#${id}-paper)" opacity="${grain}" style="mix-blend-mode:multiply"/>` : '';
  const paperLines = notebook && !fullPhoto ? `<defs><pattern id="${id}-notebook" width="${notebook.size}" height="${notebook.size}" patternUnits="userSpaceOnUse"><path d="M0 ${notebook.size}V0H${notebook.size}" fill="none" stroke="${notebook.color}" stroke-width=".75" opacity=".37"/></pattern></defs><rect width="${width}" height="${height}" fill="url(#${id}-notebook)"/>` : '';
  const stitching = frame && !fullPhoto ? `<rect x="${frame.x}" y="${frame.y}" width="${frame.width}" height="${frame.height}" rx="${frame.radius}" fill="none" stroke="${frame.color}" stroke-width="1" stroke-dasharray="2.5 3"/><rect x="${frame.x + 5}" y="${frame.y + 5}" width="${frame.width - 10}" height="${frame.height - 10}" rx="${frame.radius - 5}" fill="none" stroke="${frame.color}" stroke-opacity=".48" stroke-width=".7"/>` : '';
  let panel = datePanel;
  if (datePanel && (data.layoutPreset || data.layoutPosition || headerDX || headerDY || scale !== 1 || gridX !== layout.grid.x || gridY !== layout.grid.y)) {
    const bounds = [gridBounds];
    if (datePanel.y < layout.heading.y) bounds.push(headerBounds);
    const x = Math.max(0, Math.min(...bounds.map(b => b.x)) - 16);
    const y = Math.max(0, Math.min(...bounds.map(b => b.y)) - 16);
    panel = { ...datePanel, x, y,
      width: Math.min(width, Math.max(...bounds.map(b => b.x + b.width)) + 16) - x,
      height: Math.min(height, Math.max(...bounds.map(b => b.y + b.height)) + 16) - y };
  }
  const dateBackdrop = panel ? `<rect x="${panel.x}" y="${panel.y}" width="${panel.width}" height="${panel.height}" rx="${panel.radius}" fill="${panel.fill}" fill-opacity="${fullPhoto ? 0.46 : panel.opacity}"/>` : '';
  const footer = Array.from(data.message).slice(0, 65).join('');
  const dateSize = grid.dateSize ?? 16;
  const weekdayRow = columns.map(({ text, weekend }, column) =>
    label(xAt(column), 0, text, grid.weekdaySize ?? 11, weekend ? headingColor : gridColor, gridFont),
  ).join('');
  const dateRows = cells.filter(({ current }) => current || data.adjacentDates).map((cell) => {
    const x = xAt(cell.column);
    const y = firstRow + cell.row * grid.rowHeight;
    const alignedX = grid.align === 'start' ? x - columnWidth / 2 + 4 : x;
    const textAnchor = grid.align === 'start' && !dateLabels.has(cell.id) ? 'start' : 'middle';
    const marked = dateLabels.has(cell.id);
    const note = dateLabels.get(cell.id);
    const ring = grid.circles && !marked ? `<circle cx="${x}" cy="${y - dateSize * .33}" r="${Math.min(columnWidth, grid.rowHeight) * .45}" fill="none" stroke="${gridColor}" stroke-opacity=".32" stroke-width=".6"/>` : '';
    const marker = marked ? `<circle cx="${x}" cy="${y - dateSize * 0.31}" r="${Math.min(11.6, columnWidth / 2 - 1, grid.firstRow === undefined ? 11.6 : grid.rowHeight * 0.46)}" fill="${headingColor}" opacity=".20"/>` : '';
    const ink = marked || columns[cell.column].weekend ? headingColor : gridColor;
    const dateText = label(marked ? x : alignedX, y, cell.day, dateSize, ink, gridFont, '', textAnchor);
    const annotation = note ? label(x, y + Math.min(10, grid.rowHeight * 0.48), note, resizeText(note, Math.min(8, grid.rowHeight * 0.44), columnWidth - 3), ink, gridFont) : '';
    const action = interactive && cell.current ? `data-action="select-calendar-date" data-date="${cell.id}" tabindex="0" role="button" aria-label="标记 ${cell.id}${note ? ' ' + escape(note) : ''}"` : '';
    const hitArea = action ? `<rect x="${x - columnWidth / 2}" y="${y - Math.min(20, grid.rowHeight * 0.75)}" width="${columnWidth}" height="${grid.rowHeight}" fill="transparent"/>` : '';
    return `<g opacity="${cell.current ? 1 : .42}" ${action}>${hitArea}${ring}${marker}${dateText}${annotation}</g>`;
  }).join('');
  const left = -grid.width / 2;
  const right = grid.width / 2;
  const rows = cells.length / 7;
  const bottom = divider + rows * grid.rowHeight;
  const weekends = grid.weekends ? columns.map(({ weekend }, col) => weekend
    ? `<rect x="${xAt(col) - columnWidth * .46}" y="-15" width="${columnWidth * .92}" height="${gridBounds.height / scale}" rx="5" fill="${headingColor}" fill-opacity=".12"/>`
    : '').join('') : '';
  let rules = `M${left} -15H${right}M${left} ${divider}H${right}`;
  if (grid.rules === 'grid') {
    rules += Array.from({ length: rows }, (_, row) => `M${left} ${divider + (row + 1) * grid.rowHeight}H${right}`).join('');
    rules += Array.from({ length: 8 }, (_, column) => `M${left + columnWidth * column} -15V${bottom}`).join('');
  }
  const line = grid.rules === 'none' ? '' : `<path d="${rules}" fill="none" stroke="${gridColor}" stroke-opacity="${grid.ruleOpacity ?? 0.36}" stroke-width=".6"/>`;
  const [yearX, yearY] = heading.year ?? [58, -28];
  const [subtitleX, subtitleY] = heading.subtitle ?? [heading.x, 24];
  const anchor = heading.anchor ?? 'middle';
  const italic = heading.italic ? 'font-style="italic"' : '';
  const alternateMonth = heading.year ? '' : label(302, headingY + 25, data.monthFormat === 'chinese' ? monthNumber : `${month + 1} 月`, 12, headingColor, headingFont);
  const headingLabels = label(yearX, headingY + yearY, year, 13, headingColor, headingFont, 'letter-spacing="2.5"', heading.yearAnchor ?? anchor)
    + label(heading.x, headingY, monthName, headingSize, headingColor, headingFont, italic, anchor)
    + alternateMonth
    + label(subtitleX, headingY + subtitleY, subheading, subtitleSize, headingColor, headingFont, '', anchor);
  const footerLayout = layout.footer ?? { x: width / 2, y: 610, width: 276 };
  const footerSize = resizeText(footer, 11 * numberInRange(data.footerSize, 72, 132, 100) / 100, footerLayout.width);
  const blurArea = { left: gridBounds.x, top: gridY, width: gridBounds.width, height: (firstRow + 10 + (rows - 1) * grid.rowHeight) * scale };
  let focusLabel = '';
  if (focus) {
    const currentDays = cells.filter(cell => cell.current);
    const highlighted = currentDays.find(cell => dateLabels.has(cell.id));
    const day = highlighted?.day ?? Math.min(focus.day ?? 1, currentDays.length);
    focusLabel = label(focus.x, focus.y, focus.month ? month + 1 : day, focus.size, headingColor, headingFont);
  }
  const background = artwork && !fullPhoto ? templateArtwork(layout, id) : '';
  const picture = !artwork || photo ? photoLayer(layout, data, id, photo, blurArea) : '';

  const headerHandle = interactive ? `<rect x="${headerBounds.x - headerDX}" y="${headerBounds.y - headerDY}" width="${headerBounds.width}" height="${headerBounds.height}" fill="transparent"/>` : '';
  const gridHandle = interactive ? `<rect x="${left}" y="-15" width="${grid.width}" height="${gridBounds.height / scale}" fill="transparent"/>` : '';
  const headerGroup = `<g ${interactive ? 'data-layout-part="header"' : ''} transform="translate(${headerDX} ${headerDY})">${headerHandle}${headingLabels}${focusLabel}</g>`;
  const gridGroup = `<g ${interactive ? 'data-layout-part="grid"' : ''} transform="translate(${gridX} ${gridY}) scale(${scale})">${gridHandle}${weekends}${line}${weekdayRow}${dateRows}</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" class="calendar-art" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" style="--calendar-ratio:${width / height}" ${interactive ? 'role="group"' : 'role="img"'} aria-label="${escape(template.name)} ${year} ${escape(monthName)}"><rect width="${width}" height="${height}" fill="${layout.paper}"/>${background}${grainLayer}${paperLines}${picture}${stitching}${dateBackdrop}${headerGroup}${gridGroup}${label(footerLayout.x, footerLayout.y, footer, footerSize, color(data.footerColor, defaults.footerColor), font(data.footerFont, defaults.footerFont))}</svg>`;
}
