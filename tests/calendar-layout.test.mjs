import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { annuals } from '../packages/core/annual.mjs';
import { monthData } from '../packages/core/calendar.mjs';
import { compose } from '../packages/core/series.mjs';
import { calendarArt } from '../packages/core/calendar-art.mjs';
import { defaultLayout, gridStyles, headerStyles, layoutPresets, layoutState, positions } from '../packages/core/calendar-layout.mjs';
import { stylePatch } from '../packages/core/calendar-sync.mjs';
import { calendarPanel } from '../packages/browser/calendar-panel.mjs';

const figs = annuals.find(c => c.id === 'year-fig-table');
function page(month, year = 2028) {
  const template = compose(figs, figs.slots[month-1]);
  return { template, data: { ...template.calendar.defaults, year, month: month-1 } };
}
function boundsInside(template, state) {
  for (const box of [state.headerBounds, state.gridBounds]) {
    assert.ok(box.x >= -0.001 && box.y >= -0.001);
    assert.ok(box.x + box.width <= template.calendar.width + 0.001);
    assert.ok(box.y + box.height <= template.calendar.height + 0.001);
  }
}

test('The fig series keeps January and its spring paintings, with twelve unique illustrations and editable dates', () => {
  const hashes = new Set();
  const centers = new Set();
  const jan = page(1).template.calendar;
  assert.deepEqual(figs.slots.map(slot => slot.preview.split('/').pop()), [
    'fig-table-almond.png', 'fig-apple-pie-rose.png', 'fig-apple-branch-spring.png',
    'fig-pear-bowl-jade.png', 'fig-avocado-toast-vanilla.png', 'fig-cherry-glass-lilac.png',
    'fig-lychee.png', 'fig-mangosteen.png', 'fig-sweet-peppers.png',
    'fig-passionfruit.png', 'fig-pomegranate.png', 'fig-blood-orange.png',
  ]);
  const papers = new Set();
  const firstHalfLayout = [
    // title x/y, grid y/width, footer y
    [180,267,316,264,435], [180,78,131,264,253], [228,302,355,222,477],
    [136,303,356,230,478], [180,221,274,264,396], [231,77,130,215,252],
  ];
  for (const slot of figs.slots) {
    const n = slot.month, {template, data} = page(n);
    const c = template.calendar;
    assert.equal(c.illustration.src, slot.preview);
    assert.equal(compose(figs, {...slot, preview:null}).calendar.illustration.src,slot.preview);
    assert.equal(c.heading.family,jan.heading.family);
    assert.equal(c.grid.family,jan.grid.family);
    const image = readFileSync(new URL(slot.preview));
    hashes.add(createHash('sha256').update(image).digest('hex'));
    centers.add([c.heading.x,c.heading.y].join(','));
    assert.deepEqual(c.artwork.patches,[]);
    assert.deepEqual([image.readUInt32BE(16),image.readUInt32BE(20)],[1024,1536]);
    papers.add(c.paper);
    if (n <= 6) {
      assert.deepEqual([c.heading.x,c.heading.y,c.grid.y,c.grid.width,c.footer.y],firstHalfLayout[n-1]);
      assert.equal(c.grid.x,c.heading.x);
      assert.equal(data.headingColor,'#4c2853');
      assert.equal(data.gridColor,'#23374b');
      assert.equal(data.footerColor,'#23374b');
    }
    const state = layoutState(template,{...data,title:'这一月的故事',message:'留给自己的话'});
    boundsInside(template,state);
    assert.equal(state.overlap,false);
    const svg=calendarArt(template,data,'live');
    assert.equal((svg.match(/data-date="/g)||[]).length,new Date(Date.UTC(2028,n,0)).getUTCDate());
    if (n===2) assert.match(svg,/2028-02-29/);
    assert.ok(svg.includes(slot.preview));
  }
  assert.equal(papers.size,12);
  assert.equal(hashes.size,12);
  assert.equal(centers.size,12);
  for (const c of annuals.filter(item=>item.id!==figs.id))
    assert.equal(new Set(c.slots.map(slot=>slot.preview)).size,1);
});

test('July–December palettes and layout bounds hold for months with six date rows', () => {
  const papers = new Set();
  const inks = new Set();
  const january = page(1);
  // One Sunday-first, six-week example for each master, July through December.
  for (const [index,year] of [2028,2026,2029,2027,2031,2028].entries()) {
    const n = index + 7;
    const {template,data} = page(n,year);
    const {paper,footer} = template.calendar;
    papers.add(paper);
    inks.add(data.headingColor + '/' + data.gridColor);
    const fields = {...data,weekStart:0,title:'时令鲜味',message:'留给自己的话'};
    const dates = monthData(fields);
    assert.equal(dates.cells.length,42);
    const lastDay = dates.cells.filter(cell => cell.current).at(-1);
    assert.equal(lastDay.row,5);
    const state = layoutState(template,fields);
    boundsInside(template,state);
    assert.equal(state.overlap,false);
    assert.ok(state.gridBounds.y + state.gridBounds.height <= footer.y);
    assert.ok(footer.y < template.calendar.height);
    const svg = calendarArt(template,{...fields,highlights:[{date:lastDay.id,label:'月末'}]},'out-'+n);
    assert.match(svg,/月末/);
    for (const ink of [paper, data.headingColor, data.gridColor]) {
      assert.match(ink,/^#[a-f\d]{6}$/i);
      assert.ok(svg.includes('fill="' + ink + '"'));
    }
    const synced = {...fields,...stylePatch(january.template,january.data,'complete',fields)};
    assert.deepEqual(layoutState(template,synced).grid,january.template.calendar.grid);
    const output = calendarArt(template,synced,'out-'+n);
    assert.ok(output.includes(template.calendar.illustration.src));
    assert.ok(output.includes('fill="' + paper + '"'));
    assert.ok(!output.includes(january.template.calendar.illustration.src));
  }
  assert.equal(papers.size,6);
  assert.ok(inks.size > 1);
});

test('The shared layout panel offers the live 30 designs and keeps the current artwork and six-week dates', () => {
  const { template, data } = page(3,2025);
  assert.equal(layoutPresets().length,30);
  assert.deepEqual(layoutPresets().map(p=>p.id),annuals.filter(c=>c.status==='live').map(c=>c.source));
  assert.equal((calendarPanel(template,data,'layout',{}, {layout:true}).match(/data-layout-preset=/g)||[]).length,30);
  assert.equal(calendarPanel(template,data,'photo',{}).includes('data-tab="layout"'),false);
  assert.equal(headerStyles.length,7);
  assert.equal(gridStyles.length,8);
  assert.equal(positions.length,9);
  for (const {id:layoutPreset} of layoutPresets()) {
    for (const {id:layoutPosition} of positions) {
      const fields = { ...data, layoutPreset, layoutPosition, headingSize:132,gridSize:110 };
      const state = layoutState(template,fields);
      boundsInside(template,state);
      assert.equal(state.overlap,false);
    }
    const output = calendarArt(template,{...data,layoutPreset},'out-3');
    assert.ok(output.includes(template.calendar.illustration.src));
    assert.doesNotMatch(output,/NaN|data-layout-part|data-action=/);
  }
});

test('Dragging header and dates independently, undo/reset geometry and keep export consistent', () => {
  const {template,data} = page(5);
  const original = layoutState(template,data);
  const moved={...data,headerXPercent:42,headerYPercent:38};
  const state=layoutState(template,moved);
  assert.equal(state.headerXPercent,42);
  assert.deepEqual(state.gridBounds,original.gridBounds);
  const both = {...moved,gridXPercent:50,gridYPercent:58,headerStyle:'bilingual',gridStyle:'circles'};
  const modified=layoutState(template,both);
  assert.ok(Math.abs(modified.gridYPercent - 58) < 1e-8);
  for(const mode of ['live','preview-5','out-5']) {
    const svg=calendarArt(template,both,mode);
    assert.match(svg,/MAY · 5 月/);
    assert.ok(svg.includes('translate('+modified.gridX+' '+modified.gridY+')'));
    assert.equal(svg.includes('data-layout-part='),mode==='live');
  }
  assert.equal(layoutState(template,{...both,gridYPercent:38}).overlap,true);
  assert.deepEqual(layoutState(template,{...both,...defaultLayout(template)}),original);
});

test('Year sync keeps each month’s artwork and personal fields, and moves dates only for complete layout', () => {
  const march = page(3);
  const june = page(6);
  const source = {...march.data,headingColor:'#385fab',gridColor:'#b04020',headerStyle:'serif',gridStyle:'handwritten',weekStart:1};
  const target = {...june.data, title:'六月',message:'夏至',photo:'my-picture',highlights:[{date:'2028-06-01',label:'儿童节'}],
    headerStyle:'bilingual',gridStyle:'circles',gridXPercent:55,headerYPercent:20};
  for(const mode of ['fonts','grid','complete']){
    const patch=stylePatch(march.template,source,mode,target);
    const result={...target,...patch};
    for (const k of ['year','month','title','photo','message','highlights']) assert.deepEqual(result[k],target[k]);
    const svg=calendarArt(june.template,result,'out-6');
    assert.ok(svg.includes(june.template.calendar.illustration.src));
    assert.ok(!svg.includes(march.template.calendar.illustration.src));
    assert.match(svg,/儿童节/);
    if(mode==='complete'){
      assert.deepEqual(layoutState(june.template,result).grid,layoutState(march.template,source).grid);
      assert.equal(layoutState(june.template,result).heading.y,march.template.calendar.heading.y);
      assert.equal(result.gridXPercent,'');
    } else {
      assert.equal(result.gridXPercent,55);
      assert.equal(result.headerYPercent,20);
      assert.equal(result.headerStyle,'bilingual');
      if(mode==='fonts'){
        assert.equal(result.gridStyle,'circles');
        assert.equal(result.weekStart,target.weekStart);
        assert.match(svg,/font-family="Georgia, Times New Roman/);
      } else {
        assert.equal(result.gridStyle,'handwritten');
        assert.equal(result.weekStart,1);
        assert.equal(result.headingColor,target.headingColor);
      }
    }
  }
});
