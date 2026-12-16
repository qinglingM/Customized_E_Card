import { calendarArt } from '../core/calendar-art.mjs?v=layout2';
import { escapeMarkup as e } from '../core/catalog.mjs?v=layout2';
import {
  defaultLayout, gridStyles, headerStyles, layoutFields, layoutPresets, layoutState, positions,
} from '../core/calendar-layout.mjs?v=layout2';

const offsets = { headingOffset: 0, gridX: 0, gridY: 0 };
const initial = defaultLayout();

function styleSelect(title, field, choices) {
  return `<label class="calendar-field">${title}<select data-layout-field="${field}">
    <option value="">跟随版式</option>
    ${choices.map(({ id, name }) => `<option value="${e(id)}">${e(name)}</option>`).join('')}
  </select></label>`;
}

export function layoutPanel(template) {
  const presets = layoutPresets(template);
  return `<div class="layout-line"><strong>本月排版</strong>
    <button type="button" data-layout-reset>恢复本月推荐</button></div>
  <div class="layout-position">
    <div class="layout-anchors" role="group" aria-label="整体位置">
      ${positions.map(({ id, name }) => `<button type="button" data-layout-anchor="${e(id)}"
        title="${e(name)}" aria-label="${e(name)}"><span></span></button>`).join('')}
    </div>
    <div class="layout-move">
      <b>整体位置 · <span data-layout-location></span></b>
      <small>在画布上拖动月份或日期</small>
      <label><input type="checkbox" data-layout-together>一起移动</label>
    </div>
  </div>
  <small class="layout-warning" role="status" hidden>月份与日期有重叠，拖动即可调整。</small>
  <div class="calendar-columns">
    ${styleSelect('月份标题', 'headerStyle', headerStyles)}
    ${styleSelect('日期网格', 'gridStyle', gridStyles)}
  </div>
  <div class="layout-line"><strong>版式库</strong><small>${presets.length} 款 · 仅更换排版</small></div>
  <div class="layout-presets" role="group" aria-label="版式库">
    ${presets.map(({ id, name }) => `<button type="button" data-layout-preset="${e(id)}" title="${e(name)}">
      <span aria-hidden="true"></span><span>${e(name)}</span></button>`).join('')}
  </div>`;
}

// Reuse one URL per uploaded photo. The thumbnails are disposable views, never draft data.
function observePresets(group, template, data) {
  const urls = [];
  function shared(src) {
    if (!src?.startsWith('data:image/') || !src.includes(';base64,')) return src;
    const [meta, encoded] = src.split(',');
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: meta.slice(5, -7) }));
    urls.push(url);
    return url;
  }
  const { illustration } = template.calendar;
  const t = { ...template, calendar: { ...template.calendar, illustration: { ...illustration, src: shared(illustration.src) } } };
  const styled = data.photoVariant === 'styled' && data.photoPlacement !== 'background' && data.styledPhoto;
  const fields = { ...data, ...initial, photo: shared(styled || data.photo), styledPhoto: '', paperTexture: 0 };
  const scroller = group.querySelector('.layout-presets');
  const observer = new IntersectionObserver(entries => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting || !target.isConnected) continue;
      const layoutPreset = target.dataset.layoutPreset;
      target.firstElementChild.innerHTML = calendarArt(t, { ...fields, layoutPreset }, 'layout-' + layoutPreset);
      observer.unobserve(target);
    }
  }, { root: scroller, rootMargin: '100px 0px' });
  scroller.querySelectorAll('button').forEach(button => observer.observe(button));
  return () => {
    observer.disconnect();
    urls.forEach(url => URL.revokeObjectURL(url));
  };
}

export function bindLayoutPanel({ root, template, getData, change, signal, notify }) {
  const panel = root.querySelector('#panel');
  const canvas = root.querySelector('#canvas');
  const recommended = defaultLayout(template);
  let group, dispose, together = false;

  function refresh() {
    const next = panel.querySelector('[data-calendar-group="layout"]:not([hidden])');
    const mounted = group !== next;
    if (mounted) {
      dispose?.();
      group = next;
      canvas.classList.toggle('layout-editing', !!group);
      dispose = group && observePresets(group, template, getData());
    }
    if (!group) return;
    const data = getData();
    const isDefault = layoutFields.every(key => (data[key] ?? initial[key]) === recommended[key]);
    group.querySelector('[data-layout-reset]').disabled = isDefault;
    const location = positions.find(p => p.id === data.layoutPosition);
    const custom = layoutFields.some(key => key.endsWith('Percent') && data[key] !== '' && data[key] != null);
    group.querySelector('[data-layout-location]').textContent = location?.name || (custom ? '自由' : '默认');
    group.querySelector('[data-layout-together]').checked = together;
    group.querySelector('.layout-warning').hidden = !layoutState(template, data).overlap;
    for (const select of group.querySelectorAll('[data-layout-field]')) {
      select.value = data[select.dataset.layoutField] || '';
    }
    for (const button of group.querySelectorAll('[data-layout-anchor]')) {
      button.setAttribute('aria-pressed', String(button.dataset.layoutAnchor === location?.id));
    }
    for (const button of group.querySelectorAll('[data-layout-preset]')) {
      const selected = button.dataset.layoutPreset === data.layoutPreset;
      button.setAttribute('aria-pressed', String(selected));
      if (selected && mounted) button.parentElement.scrollTop = Math.max(0, button.offsetTop - 4);
    }
  }
  function apply(fields) {
    change(fields);
    refresh();
  }
  panel.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!group || !button || !group.contains(button)) return;
    const { layoutAnchor, layoutPreset, layoutReset } = button.dataset;
    if (layoutReset !== undefined) {
      apply(recommended);
      group.querySelector('.layout-presets').scrollTop = 0;
      notify('已恢复本月推荐排版');
    } else if (layoutPreset) {
      apply({ ...initial, layoutPreset });
    } else if (layoutAnchor) {
      apply({ ...offsets, layoutPosition: layoutAnchor,
        headerXPercent: '', headerYPercent: '', gridXPercent: '', gridYPercent: '' });
    }
  }, { signal });
  panel.addEventListener('change', ({ target }) => {
    if (target.hasAttribute('data-layout-together')) together = target.checked;
    if (target.dataset.layoutField) apply({ [target.dataset.layoutField]: target.value });
  }, { signal });

  bindDrag(canvas, template, getData, apply, () => together, signal);
  // The editor replaces #panel's children on tab changes, undo and redo.
  const observer = new MutationObserver(refresh);
  observer.observe(panel, { childList: true });
  signal.addEventListener('abort', () => { observer.disconnect(); dispose?.(); }, { once: true });
  refresh();
  return refresh;
}

// Preview by translating just the selected groups. Commit all coordinates in one
// history step when the pointer is released, without flattening the live SVG.
function bindDrag(canvas, template, getData, apply, together, signal) {
  let drag, suppressClick = false;
  const { width, height } = template.calendar;
  const options = { signal, capture: true };
  canvas.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick = false;
  }, options);
  canvas.addEventListener('pointerdown', event => {
    suppressClick = false;
    const hit = event.target.closest('[data-layout-part]');
    if (!hit || !canvas.classList.contains('layout-editing') || drag || event.button !== 0 || !event.isPrimary) return;
    const svg = hit.ownerSVGElement;
    const state = layoutState(template, getData());
    const parts = together() ? ['header', 'grid'] : [hit.dataset.layoutPart];
    const items = parts.map(part => {
      const node = svg.querySelector(`[data-layout-part="${part}"]`);
      return { node, transform: node.getAttribute('transform') || '', box: state[part + 'Bounds'] };
    });
    const inverse = svg.getScreenCTM().inverse();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, items, parts, svg, state, inverse };
  }, options);

  function axis(value, length, start, size, tolerance) {
    const left = Math.min(...drag.items.map(({ box }) => box[start]));
    const right = Math.max(...drag.items.map(({ box }) => box[start] + box[size]));
    const mid = (length - right - left) / 2;
    const target = Math.abs(value - mid) <= tolerance ? mid : value;
    return Math.max(5 - left, Math.min(target, length - 5 - right));
  }

  window.addEventListener('pointermove', event => {
    if (!drag || drag.id !== event.pointerId) return;
    const { svg, inverse, items, x, y, state, parts } = drag;
    const dx = event.clientX - x, dy = event.clientY - y;
    if (!drag.guide) {
      if (Math.hypot(dx, dy) < 4) return;
      if (!svg.isConnected) { drag = null; return; }
      canvas.setPointerCapture(event.pointerId);
      canvas.classList.add('layout-dragging');
      drag.guide = document.createElementNS(svg.namespaceURI, 'path');
      drag.guide.setAttribute('class', 'layout-guides');
      svg.append(drag.guide);
    }
    const tx = axis(dx * inverse.a, width, 'x', 'width', 4 * inverse.a);
    const ty = axis(dy * inverse.d, height, 'y', 'height', 4 * inverse.d);
    const moved = { ...offsets, layoutPosition: '' };
    for (const part of ['header', 'grid']) {
      const selected = parts.includes(part);
      moved[part + 'XPercent'] = state[part + 'XPercent'] + (selected ? 100 * tx / width : 0);
      moved[part + 'YPercent'] = state[part + 'YPercent'] + (selected ? 100 * ty / height : 0);
    }
    drag.patch = tx || ty ? moved : null;
    const guides = [`M${width / 2} 0V${height} M0 ${height / 2}H${width}`];
    for (const { node, transform, box } of items) {
      node.setAttribute('transform', `translate(${tx} ${ty}) ${transform}`);
      guides.push(`M${box.x + tx} ${box.y + ty}h${box.width}v${box.height}h-${box.width}Z`);
    }
    drag.guide.setAttribute('d', guides.join(' '));
  }, options);

  function finish(event) {
    if (!drag || (event.pointerId != null && drag.id !== event.pointerId)) return;
    const { id, patch, items, guide } = drag;
    drag = null;
    if (!guide) return;
    suppressClick = true;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    guide.remove();
    canvas.classList.remove('layout-dragging');
    for (const { node, transform } of items) node.setAttribute('transform', transform);
    if (patch && event.type === 'pointerup') apply(patch);
  }
  window.addEventListener('pointerup', finish, options);
  window.addEventListener('pointercancel', finish, options);
  window.addEventListener('blur', finish, { signal });
  window.addEventListener('keydown', event => { if (event.key === 'Escape') finish(event); }, options);
  // Touch starts with implicit capture on the SVG child before we take it.
  canvas.addEventListener('lostpointercapture', event => { if (event.target === canvas) finish(event); }, { signal });
}
