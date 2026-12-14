# Ringside — The Big Top | Single-file recreation prompt

Build the complete Ringside art-print shop as one ready-to-open `index.html`. Return the entire file. Include the head, CSS, SVG icons, embedded Latin WOFF2 fonts, data, WebGL scene, animations, accessible DOM controls and working shop interactions. Use vanilla JavaScript and the specified three.js module. Require no compilation, package installation or server code. The two network dependencies at runtime are three.js and one artwork sheet.

The first screen is a continuous, first-person walk inside a circular exhibition. The centre of the ring stays on the visitor’s left. The warm cream walls curve away to the left. A tomato-red floor sweeps into the foreground, a radial striped circus canopy spans the gap overhead and gold-framed prints recede along both walls. Keep the storefront typography fixed over the WebGL viewport. At rest the entire scene is still. Preserve the layout, wording, measurements, colour values and timing below. Do not add a landing screen, instructions modal, decorative badges, background music, auto-rotation, extra images or a marketing section.

## 1. Source material and font files

Use `<!doctype html>`, `<html lang="en">`, UTF-8, `width=device-width, initial-scale=1, viewport-fit=cover` and the exact document title `Ringside — The Big Top`. Put this import map before the module.

```html
<script type="importmap">
{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js"}}
</script>
```

Use `await import('three')` inside the inline module. Add an anonymous module preload for the same URL. Preconnect to the image proxy. Make the list and product UI independent of WebGL so they continue working if WebGL is unavailable.

Original PNG, for provenance only

```text
https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261204_134954_c3fa3721-a18c-4f84-9aa8-49a2f5ef5b20.png
```

Exact runtime URL, including its query order

```text
https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261204_134954_c3fa3721-a18c-4f84-9aa8-49a2f5ef5b20.png&w=1744&q=85
```

Load a single `Image`, setting `crossOrigin = "anonymous"` before `src`. The proxy returns a 1744 × 2336 WebP sheet and allows cross-origin use. Use that same URL for every CSS crop. Never cut the sheet into separate files, redraw it, serve a duplicate, include its bytes in the HTML or substitute other art. Use canvas only for surface gradients, stripes and wall typography. Draw interface icons as thin inline SVG.

### Nine rectangles

Rows and columns are zero-based. Keep the supplied end coordinates in the subtraction exactly as written. There is no extra pixel at either edge.

```js
const columns = [[0,579],[585,1157],[1164,1743]]
const rows = [[0,760],[769,1534],[1543,2335]]
const [l,r] = columns[i % 3]
const [t,b] = rows[Math.floor(i / 3)]
const x = l + 6, y = t + 6, w = r - l - 12, h = b - t - 12
```

| i | x | y | w | h | Title | Artist | Year | USD |
|---|---:|---:|---:|---:|---|---|---:|---:|
| 0 | 6 | 6 | 567 | 748 | Step Right Up | Odile Brassard | 2024 | 60 |
| 1 | 591 | 6 | 560 | 748 | The Juggler | Remy Castell | 2024 | 60 |
| 2 | 1170 | 6 | 567 | 748 | High Wire | Juno Varga | 2023 | 55 |
| 3 | 6 | 775 | 567 | 753 | Ringmaster | Felix Amaro | 2024 | 60 |
| 4 | 591 | 775 | 560 | 753 | Strongman | Bruno Kessel | 2023 | 50 |
| 5 | 1170 | 775 | 567 | 753 | Show Time | Mira Delane | 2024 | 60 |
| 6 | 6 | 1549 | 567 | 780 | Balloon Seller | Sasha Pell | 2022 | 65 |
| 7 | 591 | 1549 | 560 | 780 | Tightrope | Nico Ferrante | 2024 | 55 |
| 8 | 1170 | 1549 | 567 | 780 | Last Act | Ada Morrow | 2023 | 55 |

Use these description openings in the same order.

1. A ringmaster's silhouette stepping into the spotlight
2. A harlequin juggler keeping five coloured balls in the air
3. A tightrope walker balancing high above the striped tent
4. The ringmaster in his red tailcoat taking a bow
5. A strongman lifting a round iron barbell
6. Red velvet curtains opening onto a golden spotlight
7. A balloon seller with a bright bunch of balloons
8. An acrobat crossing the high wire under the stars
9. The big top glowing at night under strings of bunting

Append the exact string `, printed in warm faded show-bill inks. Printed on archival paper with a soft matte finish.` to each opening. Use the opening by itself as the accessible image description.

Clone one shared sheet texture nine times. Set each clone’s `colorSpace` to `THREE.SRGBColorSpace` and `anisotropy` to `renderer.capabilities.getMaxAnisotropy()`. Set `repeat.set(w/1744,h/2336)`, `offset.set(x/1744,1-(y+h)/2336)`, then `needsUpdate=true`. Reuse those nine maps for all sixty installations.

On each DOM image, including the animated flyer, use `background-repeat:no-repeat`. For actual CSS content width W and height H, calculate `sx=W/w` and `sy=H/h`. Set background-size to `(1744*sx)px (2336*sy)px` and background-position to `(-x*sx)px (-y*sy)px`. Apply immediately on mount, then recalculate with ResizeObserver. Use the element’s untransformed dimensions during animations. Never use cover, contain or approximate thirds.

### Exact Latin font sources

Fetch these five files when authoring the HTML. Base64-encode them into five `@font-face` declarations using `url(data:font/woff2;base64,…) format('woff2')` with `font-display:swap`. Keep the family copyright notices and SIL Open Font License text in a CSS comment. No Google Fonts CSS request should occur at runtime.

| Family | Style | Weight | WOFF2 source |
|---|---|---|---|
| DM Mono | normal | 400 | https://fonts.gstatic.com/s/dmmono/v16/aFTU7PB1QTsUX8KYthqQBK6PYK0.woff2 |
| DM Mono | normal | 500 | https://fonts.gstatic.com/s/dmmono/v16/aFTR7PB1QTsUX8KYvumzEYOtbYf-Vlg.woff2 |
| Newsreader | italic | 400 | https://fonts.gstatic.com/s/newsreader/v26/cY9kfjOCX1hbuyalUrK439vogqC9yFZCYg7oRZaLP4obnf7fTXglsMwoT9ZHFjSShVCjzSY.woff2 |
| Newsreader | normal | 200 800 | https://fonts.gstatic.com/s/newsreader/v26/cY9VfjOCX1hbuyalUrK49dLac06G1ZGsZBtoBAbNJYQ5ayZC.woff2 |
| Oswald | normal | 200 700 | https://fonts.gstatic.com/s/oswald/v57/TK3iWkUHHAIjg752GT8Gl-1PKw.woff2 |

The family specimen pages are [Oswald](https://fonts.google.com/specimen/Oswald), [Newsreader](https://fonts.google.com/specimen/Newsreader) and [DM Mono](https://fonts.google.com/specimen/DM+Mono). Load the regular, italic and medium serif, both mono weights and the 500/600 display faces explicitly before awaiting `document.fonts.ready`. Use `Newsreader` for the logo, navigation, prose, labels and artist names. Use `Oswald` for headings and primary buttons. Use `DM Mono` for hints, prices, options, stepper, toggle, metadata and the cursor pill.

## 2. Design system

```css
:root {
  --wall:#FCEFE2;
  --ink:#2E120D;
  --ink-60:rgba(46,18,13,.6);
  --ink-35:rgba(46,18,13,.35);
  --ink-15:rgba(46,18,13,.15);
  --chip-on:#F7C3AC;
  --chip-ink:#2E120D;
  --drawer:#F8DCCF;
  --page:#FDF3E8;
  --band:#F8E6D6;
  --mat:#F3DFC8;
  --pill:#2E120D;
  --pill-ink:#FFF6EC;
  --accent:#C9392A;
  --accent-ink:#FFF6EC;
  --add-hover:#A8301F;
  --toggle:#2E120D;
  --serif:"Newsreader",Georgia,serif;
  --mono:"DM Mono",ui-monospace,monospace;
  --cond:"Oswald","Arial Narrow",sans-serif;
  --u:min(calc(100vw / 1440),calc(100vh / 900));
  --w:calc(100vw / 1440);
}
```

All measurements below with suffix `u` mean `calc(N * var(--u))`. Use u for the nav and gallery. The suffix `w` means `calc(N * var(--w))` for the product, list and bag. Use a 1440 × 900 design viewport. For every specified font size of 20 units or below use `max(11px, calculated-size)`. Text never goes below 11 CSS pixels in the interface. Use a global border-box reset, antialiasing, 100% tall html and body, hidden root overflow, zero default margins, wall background and ink text. Remove native button chrome. Inherit fonts and colours. Remove anchor underlines except the specified collection link. Keep visible keyboard focus.

Give every interactive target at least 24 × 24 CSS pixels. Use `max(24px,26u)` for icons, `max(24px,22u)` for toggle heights, `max(28px,32w)` for chips, `max(24px,24w)` for quantity controls and `max(32px,40w)` for accordion headers. The nav links and Enter link have minimum height 24px.

## 3. Construct the three.js room

Use a WebGLRenderer with antialias, DPR capped at 2, SRGB output and NoToneMapping. Scene background and linear Fog both use #FCEFE2, fog near 10 and far 46. PerspectiveCamera near .05, far 100, aspect width/height, vertical FOV 56° for width ≥ height or 70° otherwise. Update projection and renderer dimensions on resize. All surfaces use unlit MeshBasicMaterial with fog enabled. Include HemisphereLight(0xfffdf6,0xe9cfa6,1.55) and AmbientLight(0xfff6e6,.55) without changing the basic materials.

Work in metres with origin at the ring centre. Outer R=18, inner RIN=12.2, wall height H=6.2. Make each generated canvas texture sRGB.

| Surface | Geometry and transform | Canvas texture |
|---|---|---|
| Outer wall | CylinderGeometry(18,18,6.2,160,1,true), BackSide, y=3.1 | 4 × 256 top-to-bottom gradient, stops 0 #F4E2CF, .2 #FBEEDF, .6 #FBEEDF, .86 #F6E3CF, 1 #E9C9AE |
| Inner pillar | CylinderGeometry(12.2,12.2,6.2,120,1,true), FrontSide, y=3.1 | 4 × 256 top-to-bottom gradient, stops 0 #F6E7D6, .3 #FFF6EC, .8 #FCEFE2, 1 #EED6BE |
| Floor | CircleGeometry(18,160), rotation.x = −π/2, y=0 | 1024² radial gradient centred (512,512), radii 512×12.2/18 to 512, stops 0 #CF4630, .55 #DC5139, 1 #D24A33 |
| Canopy | CircleGeometry(18,160), BackSide, rotation.x = −π/2, y=6.2 | 1024² canvas centred (512,512). Fill cream #FCEFE2 then draw every odd sector #F1BBA8 in a set of 48 equal radial wedges. Start angle zero. Extend to the canvas edges. |

Set `PW=1.36`, `PH=PW*763/567`, `PY=1.95`. For every wall group at angle a and radius r set position to `(r*cos(a),0,r*sin(a))`. The outer wall gets 36 groups, `s=0…35`, `a=s*2π/36`, `r=17.98`, index `s%9`, looking at the origin. The inner wall gets 24 groups, `k=0…23`, `a=(k+.5)*2π/24`, `r=12.22`, index `(k+4)%9`, looking at twice its own position. The local positive z axis points toward the visitor.

Each group is built from back to front in this order.

| Layer | Geometry | Local centre | Finish |
|---|---|---|---|
| Halo | Plane 2.1PW × 1.75PH | (0,PY+.05,.005) | 256² radial rgba(255,232,180,.95) through 35% radius, linear fade to transparent at the rim |
| Shadow | Plane 1.25PW × 1.18PH | (.05,PY−.06,.01) | 256² radial rgba(90,30,20,.28) through 25% radius, then fade to zero |
| Frame | Box (PW+.07) × (PH+.07) × .06 | (0,PY,.045) | #C99A3E |
| Art | Plane PW × PH | (0,PY,.077) | Cropped sheet texture, white material colour |
| Label | Plane .92 × (.92×260/640) | (−PW/2+.46,PY−PH/2−.42,.02) | Transparent canvas aligned to the print’s left edge |

Disable depth writes on the halo, shadow and label, keep depth testing and fog, and control transparent draw order. On a transparent 640 × 260 canvas draw the artist with `500 58px Newsreader` at (30,82), the title with `italic 400 54px Newsreader` at (30,150), and `YEAR · PRINT` with `400 30px "DM Mono"` at (30,215) in 70% opacity. Use #2E120D throughout. Wait for the fonts, including the italic face. Use one label texture per title.

## 4. Camera and walking

Represent camera pose as `{th,r,yaw,y,pitch}`. The angular tangent points forward and outward normal points right.

```js
const c = Math.cos(th), s = Math.sin(th)
camera.position.set(r*c, y, r*s)
camera.lookAt(r*c + Math.cos(yaw)*s + Math.sin(yaw)*c,
              y + pitch,
              r*s - Math.cos(yaw)*c + Math.sin(yaw)*s)
```

Use `STEP=2*Math.PI/36`. Use the compact portrait pose only when the small layout query matches and width < height. Let D=.14 on desktop and landscape and D=.14+.9×STEP on small portraits. Both the initial settled angle and initial walking target are D. Preserve the actual geometry and ordering when choosing which print is visible. The outer copy of print 0 lies at angle 0, and can fall outside the right edge at the start.

| Pose | Desktop and landscape (r, yaw, y, pitch) | Small portrait (r, yaw, y, pitch) |
|---|---|---|
| Walk | 15.6, −.30, 1.92, −.12 | 15.4, −.42, 1.90, −.10 |
| Focus outer | 18−4.26, +π/2, PY−.52, 0 | 18−5.2, +π/2, PY−1.05, 0 |
| Focus inner | 12.2+4.26, −π/2, PY−.52, 0 | 12.2+5.2, −π/2, PY−1.05, 0 |

Only the camera moves. Do not turn or translate the gallery. Stop requesting frames once the pose is stationary. Restart the clock on new input without an accumulated idle time jump.

- Wheel input on the gallery is non-passive. Prevent page scrolling. Subtract deltaY × .0016 from the target, multiplying line-mode deltas by 33 first.
- Capture a primary pointer on press. Store client coordinates and current angle. After a Euclidean threshold of 6px, mark the gesture as a drag. Take dx if |dx| > |dy|, otherwise dy. Target = press angle + chosen displacement × .0022, or × .0042 on small screens. Left and up move forward. Clear drag state on release or cancellation.
- Use d=+1 for → or ↓ and d=−1 for ← or ↑, including the matching circle buttons. Set `target=(Math.round((target-D)/STEP)-d)*STEP+D`.
- On each animation frame with dt in seconds apply `th+=(target-th)*(1-Math.exp(-dt/.36))`. Expect a perceptible glide tail of about .8 seconds. Snap the very small remainder once the error is under .000001 radians.
- For a click, raycast only the 60 art planes. Use front faces and the nearest visible intersection. Ignore intersections obscured by the central pillar. Change grab to pointer on hover and to grabbing while dragging.
- Begin focus at the current rendered pose. Use the specified wall pose and choose the equivalent destination angle closest to current th via `a+Math.round((th-a)/(2*Math.PI))*2*Math.PI`. Never turn the long way round.
- Animate 950ms, t clamped 0…1. Ease th with `1-(1-t)**4`, yaw with `1-(1-t)**2`, r/y/pitch with `1-(1-t)**3`. Travel should lead the camera rotation. Update hint text at the start. Keep neighbouring prints visible near the edges.
- Another print moves focus to that installation. Clicking the centred work again opens the product. Empty space, Escape, a wheel gesture, drag or arrow control exits focus first, setting the new walk angle to the current th+D, using the same 950ms easing. Consume that first gesture. Ignore extra walking input while settling back.

## 5. Gallery DOM and stacking

Create `header.nav`, `main#gallery`, `.gui`, `.pill`, `section#page`, `section#list` and `aside.drawer` in that DOM order. Keep the room mounted underneath the shop. Use `inert` and correct pointer hit testing for hidden layers. The page changes without reloading the document.

### Header

Fixed at top, z-index 30, height 58u, horizontal padding 27u, aligned centre. Transparent over the room. Add a page-coloured background and 1px ink-15 bottom rule on the product and list with a .3s transition.

- Logo `Ringside` in Newsreader 500, 21u, −.01em tracking and margin-right 36u. Logo and `Index` return to the gallery.
- Links `Index`, `Shop`, `Info`, `Auctions`, `Help` in that order, Newsreader 13.5u, gap 22u, .85 opacity and full on hover. Shop opens List.
- Right-aligned group with margin-left auto and 14u gap. Search pill 159u × 27u, 1px ink-35, 99px radius, padding 0 6u 0 11u. Use a 12u magnifier on the left, `Search…` in 12u ink-60 and `⌘K` on the right in DM Mono 9u, ink-35, 1px ink-15 border and 4px radius.
- Follow with a `USD` currency pill, 27u tall, 10.5u mono, 8px downward chevron and the same border. Then account, heart and bag outline icons, each 18u inside a 26u square. Use a 24 × 24 SVG viewBox, stroke 1.6 with rounded joins/caps. Put the count on the top-right of the bag as a dark ink circle with cream mono text, minimum 16px. Hide count zero.
- Give each utility a small, dismissible interaction without changing the default screen. Search opens via click, Cmd+K or Ctrl+K and filters by title, artist and year. The heart shows bookmarked prints. Keep USD as the sole currency. Account describes guest mode. Info describes the collection. Help explains navigation and shipping. Auctions shows an empty state. Do not invent inventory, payment services or user accounts.

### Gallery and fixed controls

`main#gallery` is fixed edge-to-edge with touch-action none. Fill it with the WebGL canvas and a wall-coloured `#veil`. Use .3s opacity on the canvas. The full-screen .gui sits at z-index 20, with pointer events off except interactive children. Fade it to opacity zero over .3s, then hide visibility, on either shop surface.

- At left 27u and top 262u put two 50u diameter circles, 1.5px solid ink outline, vertically stacked with 10u gap. Use 20u left and right SVG arrows. Hover inverts to an ink fill and wall-coloured icon over .25s.
- Anchor the right-aligned uppercase hint at right 27u and bottom 229u in DM Mono 10u, tracking .12em, line-height 1.65. Use two independent lines, `Scroll or drag to walk round` and `Click a painting to look closer`. At the start of focus replace them with `Click the painting to open it` and `Esc or click away to step back`.
- Toggle at right 29u and bottom 174u. Use a 99px capsule, ink-35 1px edge, padding and gap 2u. Buttons read `GALLERY` and `LIST`, DM Mono 9.5u with .12em tracking, 22u tall before minimums and horizontal padding 14u. Active is filled #2E120D with #FFF6EC lettering. Use aria-pressed.
- Caption at left 25u and bottom 30u. Kicker `YOU ARE WALKING PAST`, mono 11.5u, .14em tracking, max-content width, margins 0 0 10u 3u. Follow with one h1 reading `THE BIG TOP`. Use Oswald 600, 170u, line-height .82, tracking .005em, nowrap, scaleX(.855) from bottom left. Aim for actual caps about 136px high. Give the overflow mask enough internal font overshoot so no glyph is clipped.
- Place `ENTER THE COLLECTION →` on the same baseline to the right. Use absolute bottom 0, margin-bottom 9u, 11u mono with .12em tracking, a 1px ink underline and 2u lower padding. Measure the transformed heading using getBoundingClientRect. Set the link’s left edge to the heading’s right edge plus 26u in the caption’s coordinate space. Update after font load and on resize. Open List when pressed.
- Place the two hint lines, kicker, headline and link each inside an overflow-hidden mask with a separately animatable inner span.
- Keep `OPEN THE PRINT` fixed at z-index 21, pointer-events none, padding 7u 13u, radius 99px, background pill, foreground pill-ink, mono 10u, .14em tracking. Fade opacity over .12s. Centre on the pointer only when hovering over the settled focused print. On small screens automatically centre the pill at x=50%, y=55% within the focused artwork’s projected bounding rectangle. Hide immediately on navigation and while moving away.

## 6. Opening choreography

Wait for both artwork decode and fonts, with a 4000ms fallback. Guard the reveal so neither a delayed texture nor returning from a product repeats it. Do not show fallback typography before the reveal.

| Target | Initial → final | Delay | Duration and curve |
|---|---|---:|---|
| Veil | Opacity 1 → 0 | 0 | 900ms ease-out |
| Camera | Walk pose with th=D+.16 and r decreased by .35 → exact walk pose at D | 0 | 1400ms, f=1−2^(−10t), set the final value exactly |
| Hint 1, hint 2, kicker, heading, link | translateY(105%) → 0 inside each mask | 250 + 60i ms, i=0…4 | 1000ms cubic-bezier(.2,.7,.2,1), backwards fill |
| Logo, link group, utility group | Opacity 0 → 1 | 550, 610, 670ms | 1000ms, same easing and backwards fill |

## 7. Product transition and product layout

Use a fixed edge-to-edge vertically scrollable `section#page` at z-index 15, background page, initially hidden. Fade it to opacity 1 in .3s. Keep the nav over it.

Project all four art plane corners through the world matrix, view and perspective projection. Convert normalized coordinates to screen pixels with `x=(ndc.x+1)*width/2`, `y=(1-ndc.y)*height/2`. Use the min and max of each axis for the source rectangle. For a card click use the card image’s current client rectangle. Capture the source before replacing content. Measure the destination hero at scrollTop zero. Keep its layout but hide its visibility until landing.

Place a fixed, pointer-transparent flyer with the exact crop at the source rectangle above the product layer. Set transform-origin 0 0. Animate from identity to `translate(dest.left-source.left, dest.top-source.top) scale(dest.width/source.width, dest.height/source.height)` in px using the Web Animations API for 300ms, cubic-bezier(.25,.75,.25,1). Restore the real print and remove the flyer on finish. Fade in details, meta row and collection band together over .15s starting 1000ms after the original click. While hidden, make details inert. Cancel previous timers and remove a stale flyer on rapid navigation.

### Product grid

Use 96w top padding and grid columns 712w and 638w with start alignment. Left side is sticky at 96w with left padding 184w and total width 544w. The image is 360w wide, aspect ratio 3/4.08, spread ring 10w in mat and soft shadow `0 2w 10w 10w rgba(58,53,80,.06)`. Below, separated by 34w, put a 360w wide space-between metadata row with `1/1`, cube outline and `View in room`, and a bookmark outline. Use mono 11w, icons 17w. Bookmark toggles the current saved print. View in room returns to focus on this work.

The right column goes in this exact order.

1. Product title, Oswald 600 uppercase 46w with unit line-height.
2. Artist, italic Newsreader 19w with 6w top margin.
3. Full description in Newsreader 14.5w, ink-60, max-width 560w, line-height 1.55, 20w top margin.
4. Price in mono 15w, 21w top margin. Always format dollars with one space after the sign and two decimals, for example `$ 60.00`.
5. `Prices include VAT. Shipping calculated at checkout.` in mono 10w, ink-60, margin-top 24w and bottom 23w.
6. Four option groups separated vertically by 21w. Each header is mono 10w uppercase with .1em tracking, followed on the same line by the current value in ink-60, original case. Give the chip row 9w top margin and 13w gaps. Use sharp corners, 1px ink-35 outline, mono 10.5w, 32w height and 14w horizontal padding. The active chip uses chip-on for border and fill, chip-ink for text. Initially select the first chip of each row. Apply choices immediately and update both text and aria-pressed. Keep base prices constant.
7. Buy row 42w below, gap 26w. Provide a 100w × 50w outlined mono 13w quantity stepper `− 1 +`, values 1…9. Let `ADD TO BAG` fill the remaining width, height 50w, Oswald 500 16w and .12em tracking. Use accent and accent-ink, add-hover on hover.
8. Start the accordion 36w below. Put 1px ink-35 rules between rows. Each 40w header uses Newsreader 15w, left aligned with a mono plus on the far right. Rotate the plus 45° on expansion. Animate the content height over .3s, e.g. CSS grid from 0fr to 1fr. Let the rows independently expand and collapse.

| Group | Options in order |
|---|---|
| Paper | Art Paper · Fine Art Paper · Recycled Paper |
| Size | 11.7 × 16.5" (A3) · 16.5 × 23.4" (A2) · 23.4 × 33.1" (A1) · 33.1 × 46.8" (A0) |
| Signature | Unsigned · Signed and Numbered |
| Frame | Unframed · Classic Frame · Framed Canvas |

Frame choices have thumbnail chips 121w × 126w with a 1px ink-15 edge and rgba(255,255,255,.35) resting fill. Centre a 38w wide, 3:4 current image above the label, with a 17w gap. The three finishes are plain, 4w spread #C99A63, and 5w spread #1d1b24. Apply the same selected fill as other chips.

Use the following accordion copy verbatim.

| Heading | Body |
|---|---|
| Paper & Sizes | Art Paper is a smooth 200 gsm matte stock. Fine Art Paper is a 310 gsm cotton rag with a soft texture. Recycled Paper is 100% post-consumer fibre. |
| Delivery Info | Prints are made to order and ship rolled in a tube within 3–5 working days. Framed pieces ship flat within 7–10 working days. |
| Returns Policy | Unframed prints can be returned within 30 days in their original tube. Signed editions are final sale. |

### Collection and list

Place the band 70w after the product grid, background band and padding 36w 0 80w 48w. Use `GET THE COLLECTION` in Oswald 600 38w with left offset −15w. Start the cards 40w below. Display the current index and next three, wrapping modulo nine. Cards are 168w wide, 87w column gap, 3:4 artwork with 7w mat spread. Below each crop, stack the title 20w down in Newsreader 500 14w, artist in italic Newsreader 13.5w and price in DM Mono 11w. Lift only the crop by 4w on hover over .35s cubic-bezier(.2,.7,.2,1). Card click captures the source rectangle, smoothly scrolls the product to the top, resets options and quantity, and repeats the flyer and 1000ms detail delay.

`section#list` is fixed fullscreen, z-index 14, background page, padding 110w 48w 80w with internal vertical scroll. Fade over .3s. Show `THE BIG TOP — ALL PRINTS` in Oswald 600 38w. Reuse exactly the same card styling and show all nine in sheet order with wrapping and 46w row gap. Include a working Gallery/List switch at the heading with LIST active when the gallery overlay is hidden. Open via LIST, Shop or Enter the collection. Every card opens its own product.

When the user chooses GALLERY, logo, Index or View in room, fade the current surface out over .3s. Find all outer wall copies of the last selected title, compare their wrapped angular distances, choose the closest and glide to its focus pose. Escape on a product or list also returns to the room. Never play the opening again.

## 8. Bag drawer

Use a fixed right-hand aside, z-index 40, width 387w, top and bottom 0, with drawer background and padding 28w 28w 28w 32w. Use a vertical flex column. Keep header and footer in place while the middle scrolls. Leave the underlying view visible without a dark scrim. Make the underlying page inert while the bag is open, focus the close button and restore focus on dismissal.

- Header reads `YOUR BAG` in Oswald 600 26w at left, with a × close control on the right. The bag icon opens the drawer over any normal view. Escape or × closes it.
- Add the current product, options and quantity. Use the print and all selected options as the line identity, including size. Add to an existing matching line. Keep different configurations separate. Only the product selection stepper has a maximum of nine per add. Bag count is the sum of quantities. Subtotal is the sum of unit prices multiplied by quantities. Never apply a fictional frame surcharge.
- Slide the drawer from translateX(101%) to 0 over .45s cubic-bezier(.1,.85,.2,1), reversing on close. Most movement happens within the first .2s. Update the count and subtotal immediately. For a newly added row, delay 750ms from the add click, then fade 0 to 1 and translateY(6w) to zero in 280ms ease-out. Only animate the new line.
- Item rows use a 66w wide 3:4 crop, 16w gap, title Newsreader 500 14w, italic artist 13w, chosen size mono 11w, then a `− q +` stepper with a trash icon at right. Minimum quantity is one. Trash removes the line, recalculates totals and shows the empty state if needed.
- If empty, show `YOUR BAG IS EMPTY` centred about 120w down, 11w mono with .12em tracking. Disable checkout when empty.
- Put a 1px ink-35 top rule above the footer. Set `Subtotal` on the left and formatted total on the right, mono 13w. Under that is a full-width `CHECKOUT →` primary button, 50w tall, Oswald 500 17w with .12em tracking, same fill, hover and text colours as Add to bag. As this is a fictional shop, checkout opens a clearly labelled local order summary. Do not collect card information, transmit personal data, charge money or create a real order.

## 9. Responsive layout

Use exactly this query for compact CSS and the JS matchMedia call.

```css
@media (max-width:819px),
       (orientation:portrait) and (max-width:1100px),
       (orientation:landscape) and (max-height:500px) {
  :root { --u:1px; --w:1px; }
}
```

Use pixels inside this layout. The smaller mode takes precedence over desktop portrait styling. Update camera FOV, radius, angle offset, canvas DPR and crop geometry when orientation changes. Preserve the selected print in focus.

| Element | Small-screen specification |
|---|---|
| Nav | Height 52, side padding 16, logo size 19. Keep only logo and 32 × 32 bag button with 20px icon. Hide the nav links, search, currency, heart and account. |
| Hint | Top 62, left/right 16, left aligned, 11px. |
| Caption | Left 14, bottom 100. Kicker 11. Headline min(23.5vw,19vh), line-height .84, wrap after THE BIG so TOP is on the second line. Stack Enter in normal flow, 12px below. |
| Arrows | Left 16, bottom 24, side by side, circles 44px. |
| Toggle | Right 16, bottom 30, button height 26. |
| Product | Padding-top 64. One column centred, max-width 680, 20px side padding. Static hero, width 100%, maximum 420, mat 8. Centre the meta row at the same width. Title 36, artist 18, description 14.5. |
| Options | 36px high chips at 11px, 8px gaps. Frame buttons min((100vw−60px)/3,190px) wide and 118px tall. Shrink to fit the content width including scrollbar space. Use two size columns when needed. Allow labels to break at spaces. |
| Buy and accordion | 100 × 50 quantity stepper, 50px high main button, 46px accordion headers. |
| Band | Padding 30px 0 60px, left padding max(20px,(100vw−640px)/2). Make a single horizontally scrolling row with snap start, 150px wide cards and 16px gaps. Keep the mat and lift inside the scrollable area. |
| List | Two equal, shrinkable columns. Fit the heading and view switch without horizontal page scrolling. |
| Drawer | Width min(88vw,380px), padding 22px vertical and 20px horizontal. |

For landscape phones up to 500px tall, the heading goes on one line at min(13vw,26vh), caption bottom 18, Enter below, no hint. Place both arrows bottom right at right 16 and bottom 24. Move the toggle to top 60, right 16. For desktop-width portrait screens with width ≥820 and aspect ratio ≤1, use 150u for the headline when the compact query does not override it.

Keep the target sizes wherever they fit. At tight heights use the following additional limits to avoid conflicts with the gallery artwork.

- On compact portraits limit the title to `max(43px,25vh - 94px)`. At heights ≤525px use caption bottom 80 and hint top 50.
- For compact widths ≤819px with aspect ≥1 and height ≥501px, use caption bottom 82 and cap the multiline heading at `max(40px,23vh - 82px)`.
- On short landscape screens also cap the one-line heading at `max(36px,41vh - 72px)`. A translucent cream backing may be used on the top-right toggle so it stays legible over a print.
- Check projected label positions against the fixed text bounds. Suppress a wall label while it sits directly behind the fixed typography, restoring it as soon as it clears. Keep all frames and artwork stationary in world space.

## 10. Accessibility, motion and final checks

Use actual buttons and links, semantic section headings, accessible names for every icon, focus-visible outlines, aria-expanded on the bag and accordion, aria-pressed on choices and toggles, and a live region for subtotal. Allow keyboard users to reach all nine products from List. Let Enter on the gallery focus the current slot or open the focused print. Avoid hijacking gallery keys and wheel input while a modal, product, list or drawer is active.

When `prefers-reduced-motion:reduce` matches, disable CSS transitions and animations, skip Web Animations API calls, and skip every delay and animated scroll. The camera immediately cuts to each destination. The current walking angle follows the target immediately. Intro, pill, flyer, details, accordion and bag must all reach their usable final states without a hidden waiting period.

Before returning the completed HTML, verify the following.

- Open the file directly with internet access. All five Latin faces load from the HTML. The artwork returns at its expected dimensions. The gallery renders with the actual print tiles. No remote font requests, image substitutions or build dependencies.
- At 1440 × 900 confirm the canopy above, tomato floor below, near-left Step Right Up and near-right Last Act, serif placards, curved perspective, navigation aligned at both top corners, large condensed heading near bottom left and the measured collection link on its right.
- Walk forward using the wheel, upward swipe, left drag and the next arrow. Test the opposite direction. Movement settles smoothly, without idle drift. A release after dragging does not open a print.
- Test both walls and the angular wrap point. Verify the correct title, 950ms focus, neighbouring frames, cursor pill, automatic small-screen pill and step-back controls.
- Click a focused print, a List card and a collection card. Verify the 300ms image flight, hidden real image during transit, details beginning at 1000ms, full description, default option labels, updated selections and smooth return to the top.
- Verify all nine List cards, collection wrapping 8 → 0 → 1 → 2, bookmark, search, quantity limits, all accordion rows, and the return to the last work.
- Add two copies of Last Act at $55 each. The count must read 2 and subtotal $ 110.00. Repeat to merge. Change size to create a new row. Test decrease, remove, empty state, close and reopen. Verify drawer movement lasts 450ms and new item delay is 750ms.
- Test 320 × 480, 320 × 568, 375 × 667, 390 × 844, 430 × 932, 568 × 320, 844 × 390, 688 × 520, 768 × 1024, 820 × 600, 1024 × 768, 1100 × 1100, 1280 × 720, 1440 × 900, 1920 × 1080 and 2560 × 1440. Confirm no horizontal document overflow, no clipped control labels, UI text ≥11px and hit areas ≥24px. Check reduced motion at phone and desktop sizes.

Deliver only the complete executable `index.html`, with all five font data URIs filled in and the original supplied proxy URL intact. Do not return abbreviated code, placeholders, separate stylesheets or an asset folder.
