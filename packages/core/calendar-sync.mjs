import { defaultLayout, layoutState } from './calendar-layout.mjs?v=layout2';
import { pinnedFont, systemFontStack } from './fonts.mjs?v=layout2';

const fonts = ['headingFont','headingColor','gridFont','gridColor','footerFont','footerColor'];
const grid = ['gridFont','gridColor','gridSize','locale','weekStart','adjacentDates'];
const complete = [...fonts, ...grid, 'monthFormat','headingSize','footerSize','paperTexture'];
const pick = (data, keys) => Object.fromEntries(keys.map(key => [key, data[key]]));
const typeStyles = ['serif', 'handwritten'];

function visibleFont(template, data, state, part) {
  const key = part + 'Font';
  const forced = part === 'heading' ? typeStyles.includes(data.headerStyle) : data.gridStyle === 'handwritten';
  const base = template.calendar.defaults[key];
  if (!forced && data[key] !== base) return data[key];
  return pinnedFont(state[part].family || systemFontStack(base)) || data[key];
}

// Only style fields cross month boundaries. Preserve personal text, media,
// dates, and the target month's own geometry unless explicitly requested.
export function stylePatch(template, data, scope, target = {}) {
  if (scope === 'fonts' || scope === 'grid') {
    const state = layoutState(template, data);
    const gridFont = visibleFont(template, data, state, 'grid');
    if (scope === 'grid') return { ...pick(data, grid), gridFont, gridStyle: data.gridStyle || '' };
    const patch = { ...pick(data, fonts), gridFont, headingFont: visibleFont(template, data, state, 'heading') };
    // Release forced font overrides without changing date rules or month format.
    if (typeStyles.includes(target.headerStyle)) patch.headerStyle = '';
    if (target.gridStyle === 'handwritten') patch.gridStyle = 'plain';
    return patch;
  }
  if (scope !== 'complete') throw Error('未选择同步方式');
  const layout = defaultLayout(template);
  for (const key of Object.keys(layout)) layout[key] = data[key] ?? layout[key];
  if (!layout.layoutPreset && !layout.layoutMonth && template.calendar.masterMonth)
    layout.layoutMonth = template.calendar.masterMonth;
  return { ...pick(data, complete), ...layout };
}
