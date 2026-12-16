import { readFile } from 'node:fs/promises';
import { paperCalendar } from '../core/calendar.mjs';
import { calendarGallery } from '../core/calendar-gallery.mjs';

const defaultBaseUrl = 'https://maas.qianwenaiapi.com/api/v1';
const defaultModel = 'qwen-image-2.1-turbo';
const supportedHosts = new Set([
  'maas.qianwenaiapi.com',
  'dashscope.aliyuncs.com',
  'dashscope-intl.aliyuncs.com',
  'dashscope-us.aliyuncs.com',
]);
const styles = new Map([
  [paperCalendar.style.id, {
    reference: new URL(paperCalendar.illustration.src),
    prompt: [
      'Use the first image as the sole reference for the subject. Preserve the identity, visible pose, number of people or pets, facial features, hair, clothing, and other identifying details. Keep all main subjects together if the photo contains a pair or group.',
      'Use the second image only as a reference for painting technique: delicate botanical watercolor, translucent pigment, softly uneven brush edges, and restrained earthy tones. Keep the first photo’s recognizable colors. Add no plants, props, or subjects from the second image.',
      'Isolate the subjects from the first photo’s setting. Arrange them as one centered illustration for a small calendar slot, with a comfortable transparent margin on every side. Return a square PNG with a real alpha channel and no simulated checkerboard. Exclude lettering, dates, calendar grids, borders, and watermarks.',
    ].join('\n\n'),
  }],
]);

const illustrationPrompts = {
  'pear-print': 'Use a two- or three-color relief print with carved, uneven contours and small areas of crosshatching. Use muted leaf greens, warm cream, and deep olive. Make a compact vertical composition suitable for a narrow image slot.',
  'plum-thread': 'Render the subject as ornamental embroidery with visible short stitches, restrained burgundy, copper pink and cream, and a little unstitched negative space. Omit the fabric background.',
  'amber-cup': 'Render the subject as softly focused editorial still life with amber highlights, warm ivory and caramel, softened edges, and translucent color. Keep the recognizable outlines clear.',
  'party-scrapbook': 'Render the subject as an original cut-paper and colored-pencil collage with warm pink, muted turquoise and ochre accents. Use irregular paper edges and a few drawn marks. Omit any paper background.',
  'tidal-light': 'Paint the subject with transparent coastal watercolor washes, quiet teal and sand tones, layered wet edges and restrained line detail. Keep the subject in a low, wide composition.',
  'garden-table': 'Paint the subject as an editorial oil-gouache still life with visible brushstrokes, warm citrus and moss accents, rich opaque color blocks, and simplified shapes.',
};
const galleryPrompts = new Map(calendarGallery.map(({ id, style }) => [
  id, `Render the subject in the illustrative tradition described by this template's style label: ${style}. Match the technique and support a small calendar illustration.`,
]));

export class StyleError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

function isImageData(value) {
  if (typeof value !== 'string') return false;
  const image = /^data:image\/(png|jpeg|webp);base64,([a-z0-9+/]+={0,2})$/i.exec(value);
  if (!image || image[2].length % 4 !== 0) return false;
  const header = Buffer.from(image[2].slice(0, 16), 'base64');
  switch (image[1].toLowerCase()) {
    case 'png': return header.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
    case 'jpeg': return header.subarray(0, 3).toString('hex') === 'ffd8ff';
    case 'webp': return header.subarray(0, 4).toString() === 'RIFF' && header.subarray(8, 12).toString() === 'WEBP';
  }
}

function qwenImageUrl(baseUrl) {
  const base = URL.parse(baseUrl);
  const workspaceHost = /^[a-z0-9-]+\.(cn-beijing|ap-southeast-1|cn-hongkong|us-east-1|eu-central-1|ap-northeast-1)\.maas\.aliyuncs\.com$/;
  if (!base || base.protocol !== 'https:' || base.username || base.password || base.port || base.search || base.hash
    || !/^\/api\/v1\/?$/.test(base.pathname)
    || (!supportedHosts.has(base.hostname) && !workspaceHost.test(base.hostname))) {
    throw new StyleError(503, 'style_endpoint_invalid');
  }
  return new URL('/api/v1/services/aigc/multimodal-generation/generation', base);
}

export async function convertCalendarPhoto(input, {
  apiKey,
  baseUrl = defaultBaseUrl,
  model = defaultModel,
  requestImage = fetch,
  signal,
} = {}) {
  if (!apiKey) throw new StyleError(503, 'style_unavailable');
  const styleId = input?.styleId;
  const treatment = Object.hasOwn(illustrationPrompts, styleId) ? illustrationPrompts[styleId] : galleryPrompts.get(styleId);
  const style = styles.get(input?.styleId) ?? (treatment && {
    prompt: [
      'Use the uploaded photo as the only reference for the subject. Preserve identity, visible pose, number of subjects, facial features, hair, clothing, and other identifying details.',
      treatment,
      'Isolate the main subjects from their original surroundings and keep them together, centered with a transparent margin. Return only the illustration on a transparent square. Exclude text, dates, logos, calendars, and frames.',
    ].join('\n\n'),
  });
  if (!style) throw new StyleError(400, 'unknown_style');
  if (!isImageData(input.image)) throw new StyleError(400, 'invalid_photo');

  const endpoint = qwenImageUrl(baseUrl);
  const content = [{ image: input.image }];
  if (style.reference) {
    const reference = await readFile(style.reference, 'base64');
    content.push({ image: `data:image/png;base64,${reference}` });
  }
  content.push({ text: style.prompt });
  let response;
  let result;
  try {
    response = await requestImage(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        input: { messages: [{ role: 'user', content }] },
        parameters: {
          n: 1,
          size: '1024*1024',
          prompt_extend: false,
          response_format: 'b64_json',
        },
      }),
      signal,
    });
    result = await response.json().catch((error) => {
      if (signal?.aborted) throw error;
      return null;
    });
  } catch {
    if (signal?.aborted) throw new StyleError(504, 'style_timeout');
    throw new StyleError(502, 'image_service_unreachable');
  }

  if (response.status === 429) throw new StyleError(429, 'style_rate_limited');
  if (response.status === 401 || response.status === 403) throw new StyleError(503, 'style_api_key_rejected');
  if (response.status === 402 || result?.code === 'Arrearage') throw new StyleError(503, 'style_quota_unavailable');
  if (!response.ok || result?.code) throw new StyleError(502, 'style_failed');

  const items = result?.output?.choices?.[0]?.message?.content;
  const image = Array.isArray(items) ? items.find((item) => typeof item?.image === 'string')?.image : undefined;
  if (!isImageData(image)) throw new StyleError(502, 'invalid_style_result');
  return { image };
}
