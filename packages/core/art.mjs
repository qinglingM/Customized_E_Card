import { defaults, escapeMarkup, fonts, palettes } from './catalog.mjs';

function txt(x, y, s, size, color, opts = '') {
  return `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" ${opts}>${escapeMarkup(s)}</text>`;
}

function wrap(s, max = 28, n = 3) {
  let a = Array.from(String(s || '')),
    out = [];
  while (a.length && out.length < n) {
    let len = Math.min(max, a.length),
      part = a.slice(0, len).join('');
    if (
      a.length > len &&
      part.includes(' ') &&
      part.lastIndexOf(' ') > len * 0.55
    )
      len = part.lastIndexOf(' ') + 1;
    out.push(a.splice(0, len).join('').trim());
  }
  if (a.length) out[out.length - 1] += '…';
  return out;
}

function lines(s, x, y, max, size, color, opts = '', n = 3) {
  return wrap(s, max, n)
    .map((l, i) => txt(x, y + i * size * 1.45, l, size, color, opts))
    .join('');
}
function flower(x, y, r, p, rot = 0) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})"><path d="M0 0Q-5 20 2 40M0 20Q-17 8-15 28Q-3 32 0 20M1 27Q16 15 14 31Q7 37 1 27" fill="${p.dark}" opacity=".75"/>${Array.from({ length: 5 }, (_, i) => `<ellipse cx="0" cy="-${r * 0.7}" rx="${r * 0.55}" ry="${r}" fill="${p.accent}" transform="rotate(${i * 72})"/>`).join('')}<circle r="${r * 0.42}" fill="${p.light}"/></g>`;
}

function stars(x, y, s, c) {
  return `<path d="M${x} ${y - s}Q${x + 1} ${y - 1} ${x + s} ${y}Q${x + 1} ${y + 1} ${x} ${y + s}Q${x - 1} ${y + 1} ${x - s} ${y}Q${x - 1} ${y - 1} ${x} ${y - s}Z" fill="${c}"/>`;
}
function landscape(x, y, w, h, p, variant = 0) {
  return `<g transform="translate(${x} ${y})"><rect width="${w}" height="${h}" fill="${p.light}"/><circle cx="${w * 0.73}" cy="${h * 0.27}" r="${h * 0.14}" fill="${variant === 2 ? '#f7eccb' : p.bg}"/><path d="M0 ${h * 0.65} L${w * 0.25} ${h * 0.29} ${w * 0.46} ${h * 0.64} ${w * 0.69} ${h * 0.36} ${w} ${h * 0.72} V${h}H0Z" fill="${p.accent}"/><path d="M0 ${h * 0.8}Q${w * 0.25} ${h * 0.52} ${w * 0.5} ${h * 0.78}T${w} ${h * 0.65}V${h}H0Z" fill="${p.dark}"/><path d="M0 ${h * 0.92}Q${w * 0.5} ${h * 0.72} ${w} ${h * 0.91}V${h}H0Z" fill="${p.ink}" opacity=".55"/></g>`;
}

function photo(x, y, w, h, p, d, id, variant = 0) {
  if (!d.photo) return landscape(x, y, w, h, p, variant);
  let z = Number(d.zoom || 100) / 100,
    dx = Number(d.offsetX || 0),
    dy = Number(d.offsetY || 0);
  return `<defs><clipPath id="clip-${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath></defs><g clip-path="url(#clip-${id})"><image href="${escapeMarkup(d.photo)}" x="${x - (w * (z - 1)) / 2 + dx}" y="${y - (h * (z - 1)) / 2 + dy}" width="${w * z}" height="${h * z}" preserveAspectRatio="xMidYMid slice"/></g>`;
}

function safeFont(d) {
  return fonts.includes(d.font) ? d.font : 'Georgia';
}
export function art(t, d = defaults(t), renderId = t.id) {
  const p = palettes[d.palette] || palettes[t.palette],
    W = 360,
    H = t.cat === 'postcard' ? 260 : 480,
    F = safeFont(d),
    mid = `text-anchor="middle" font-family="${F},serif"`,
    sans = 'font-family="Arial,sans-serif"',
    center = `${sans} text-anchor="middle" letter-spacing="2"`,
    z = Number(d.size || 100) / 100,
    sz = (n) => n * z,
    decor = d.decor !== false;
  let q = `<rect width="${W}" height="${H}" fill="${p.bg}"/>`;
  let k = t.cat,
    i = t.palette;
  if (k === 'card') {
    if (i === 0 || i === 4) {
      q += `<rect x="19" y="19" width="322" height="442" rx="150" fill="none" stroke="${p.accent}" stroke-width="1"/>`;
      if (decor)
        q += [
          [35, 80, 12, -25],
          [325, 80, 12, 25],
          [35, 355, 12, 30],
          [325, 355, 12, -30],
          [78, 425, 9, -45],
          [282, 425, 9, 45],
        ]
          .map((v) => flower(v[0], v[1], v[2], p, v[3]))
          .join('');
    } else if (decor) {
      q +=
        `<rect x="17" y="17" width="326" height="446" fill="none" stroke="${p.ink}" stroke-dasharray="3 5"/>` +
        [
          [37, 39],
          [320, 39],
          [36, 433],
          [321, 433],
        ]
          .map((v) => stars(...v, 12, p.accent))
          .join('');
    }
    q +=
      txt(180, 60, 'A LITTLE CELEBRATION', 9, p.ink, center) +
      lines(d.title, 180, 108, 17, sz(33), p.ink, mid, 2) +
      txt(
        180,
        166,
        d.name,
        sz(Math.min(36, (310 / Math.max(1, d.name.length)) * 1.4)),
        p.ink,
        mid + ' font-style="italic"',
      );
    if (d.photo) q += photo(128, 186, 104, 104, p, d, renderId, i);
    else {
      q += `<g><rect x="114" y="238" width="132" height="61" rx="5" fill="${p.accent}"/><path d="M114 247Q132 268 150 247T186 247T222 247T246 247V239H114Z" fill="${p.light}"/><ellipse cx="180" cy="237" rx="66" ry="13" fill="${p.light}"/><ellipse cx="180" cy="302" rx="83" ry="5" fill="${p.ink}" opacity=".4"/>${[143, 180, 217].map((x) => `<rect x="${x - 3}" y="211" width="6" height="25" fill="${p.dark}"/><path d="M${x} 208q-9-8 0-16q9 8 0 16" fill="${p.accent}"/>`).join('')}</g>`;
      if (d.age) q += txt(180, 285, d.age, 23, p.bg, mid);
    }
    q +=
      lines(d.message, 180, 346, 35, sz(12), p.ink, mid, 4) +
      txt(180, 430, d.sender, sz(13), p.ink, mid + ' font-style="italic"');
  }
  if (k === 'calendar') {
    let y = Math.max(1900, Math.min(2100, Number(d.year) || 2027)),
      m = Number(d.month) || 0,
      first = new Date(y, m, 1).getDay(),
      count = new Date(y, m + 1, 0).getDate();
    q +=
      photo(23, 23, 314, 204, p, d, renderId, i) +
      txt(180, 247, d.title, sz(12), p.ink, center) +
      txt(
        180,
        289,
        new Date(y, m, 1).toLocaleString('en', { month: 'long' }),
        sz(35),
        p.ink,
        mid + ' font-style="italic"',
      ) +
      txt(180, 309, String(y), 10, p.ink, center);
    ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(
      (v, j) => (q += txt(48 + j * 44, 335, v, 10, p.ink, center)),
    );
    for (let n = 1; n <= count; n++) {
      let j = first + n - 1;
      let cx = 48 + (j % 7) * 44,
        cy = 357 + Math.floor(j / 7) * 17;
      let marked =
        String(d.date || '') ===
        `${y}-${String(m + 1).padStart(2, '0')}-${String(n).padStart(2, '0')}`;
      if (marked)
        q += `<circle cx="${cx}" cy="${cy - 4}" r="8" fill="${p.accent}"/>`;
      q += txt(cx, cy, n, 10, marked ? p.bg : p.ink, mid);
    }
    q += txt(
      180,
      465,
      d.message,
      Math.min(sz(11), (300 / Math.max(1, d.message.length)) * 1.7),
      p.ink,
      mid + ' font-style="italic"',
    );
  }
  if (k === 'wedding') {
    q += `<rect x="17" y="17" width="326" height="446" rx="${i % 2 ? 0 : 155}" fill="none" stroke="${p.accent}"/><rect x="24" y="24" width="312" height="432" rx="${i % 2 ? 0 : 150}" fill="none" stroke="${p.accent}" opacity=".35"/>`;
    if (decor)
      q += [
        [40, 55, 16, -35],
        [320, 55, 16, 35],
        [42, 391, 15, 25],
        [318, 391, 15, -25],
        [78, 427, 9, -45],
        [282, 427, 9, 45],
      ]
        .map((v) => flower(v[0], v[1], v[2], p, v[3]))
        .join('');
    q += txt(180, 73, 'THE WEDDING OF', 10, p.ink, center);
    if (d.photo) {
      q += photo(132, 89, 96, 75, p, d, renderId, i);
      q += lines(
        d.name,
        180,
        197,
        21,
        sz(29),
        p.ink,
        mid + ' font-style="italic"',
        2,
      );
    } else {
      let names = d.name.split('&');
      q += txt(
        180,
        145,
        names[0].trim(),
        sz(Math.min(43, (300 / Math.max(1, names[0].length)) * 1.5)),
        p.ink,
        mid + ' font-style="italic"',
      );
      if (names.length > 1) {
        q +=
          txt(180, 185, '&', 24, p.accent, mid) +
          txt(
            180,
            229,
            names.slice(1).join('&').trim(),
            sz(40),
            p.ink,
            mid + ' font-style="italic"',
          );
      }
    }
    q +=
      txt(180, 278, d.title, sz(15), p.ink, mid) +
      `<path d="M120 294H240" stroke="${p.accent}"/>` +
      txt(180, 318, d.date, sz(13), p.ink, center) +
      lines(d.message, 180, 347, 32, sz(12), p.ink, mid, 3) +
      lines(d.sender, 180, 409, 28, sz(11), p.ink, mid, 2);
  }
  if (k === 'magazine') {
    q +=
      photo(14, 14, 332, 452, p, d, renderId, i) +
      `<rect x="14" y="14" width="332" height="452" fill="${p.ink}" opacity=".12"/>` +
      txt(
        30,
        40,
        'LITTLE RITUALS  /  ISSUE ' + d.age,
        9,
        '#fffdf2',
        sans + ' letter-spacing="1.5"',
      ) +
      txt(
        180,
        96,
        d.title,
        sz(Math.min(51, (300 / Math.max(1, d.title.length)) * 1.65)),
        '#fffdf2',
        mid + ' font-weight="bold" letter-spacing="-2"',
      ) +
      txt(
        31,
        140,
        'THE ART OF BEING YOU',
        9,
        '#fffdf2',
        sans + ' letter-spacing="1"',
      ) +
      `<rect x="25" y="343" width="310" height="105" fill="${p.bg}" opacity=".92"/>` +
      txt(
        180,
        383,
        d.name,
        sz(Math.min(39, (280 / Math.max(1, d.name.length)) * 1.5)),
        p.ink,
        mid,
      ) +
      lines(d.message, 180, 404, 35, sz(12), p.ink, mid, 2) +
      txt(180, 439, d.sender, 8, p.ink, center);
    if (decor)
      q += stars(305, 300, 20, '#fffdf2') + stars(280, 325, 9, '#fffdf2');
  }
  if (k === 'poster') {
    q += txt(
      180,
      41,
      d.title,
      sz(Math.min(22, (310 / Math.max(1, d.title.length)) * 1.6)),
      p.ink,
      mid + ' font-style="italic"',
    );
    q +=
      `<rect x="25" y="60" width="310" height="290" fill="#fffdf5"/>` +
      photo(34, 69, 292, 247, p, d, renderId, i) +
      txt(180, 338, d.date, 10, p.ink, center) +
      txt(
        180,
        393,
        d.name,
        sz(Math.min(38, (310 / Math.max(1, d.name.length)) * 1.6)),
        p.ink,
        mid,
      ) +
      lines(d.message, 180, 417, 40, sz(12), p.ink, mid, 2) +
      txt(180, 466, d.sender, 10, p.ink, center);
    if (decor)
      q += stars(37, 365, 12, p.accent) + stars(322, 365, 12, p.accent);
  }
  if (k === 'postcard') {
    q +=
      photo(12, 12, 336, 169, p, d, renderId, i) +
      txt(
        180,
        74,
        d.title,
        sz(Math.min(31, (310 / Math.max(1, d.title.length)) * 1.7)),
        '#fffdf4',
        mid + ' font-style="italic"',
      ) +
      txt(180, 202, d.name, sz(15), p.ink, mid) +
      lines(d.message, 180, 222, 53, sz(10), p.ink, mid, 2) +
      txt(180, 252, d.sender, 9, p.ink, mid + ' font-style="italic"');
    if (decor)
      q +=
        `<rect x="305" y="22" width="31" height="38" fill="${p.bg}" stroke="${p.ink}" stroke-dasharray="2 2"/>` +
        stars(320, 41, 11, p.accent);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${escapeMarkup(t.name)}">${q}</svg>`;
}
