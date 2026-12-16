import { singles, singlePrice } from './catalog.mjs?v=layout2';
import { monthMaster } from './calendar-masters.mjs?v=layout2';

export const annualId = id => id.replace(/^calendar-/, 'year-');
// Retired series keep their IDs, artwork and grant mapping for previous customers.
const retiredIds = new Set([
  'year-paper-botanical', // 冬青水彩
  'year-tidal-light',     // 潮汐灯塔
  'year-party-scrapbook', // 奶油派对
  'year-misty-lake',      // 雾山平湖
]);

export const annuals = singles.map(t=>{
  const id = annualId(t.id);
  return {
    id, source:t.id, name:t.name, style:t.style, preset:t.id.slice(9),
    status: retiredIds.has(id) ? 'retired' : 'live',
    description:id === 'year-fig-table'
      ? '从一月的无花果到十二月的血橙暖茶，蓝白花瓷陪你尝遍四季。12 张手绘果蔬插画，每月都能换照片、调排版、标记重要日期。'
      : '全年 12 个月共用这款插画。可以逐月更换照片、调整排版和记录重要日期。',
    slots:Array.from({length:12},(_,i)=>{
      const {name, preview} = monthMaster(t, i+1);
      return {
        id:id+'-'+String(i+1).padStart(2,'0'), month:i+1, name,
        preset:t.id.slice(9), preview, dx:0, dy:0, hy:0,
      };
    }),
  };
});
export const annualProducts = annuals.filter(c=>c.status==='live').flatMap(c=>[
  {id:c.id, name:c.name+' · 完整系列', kind:'series',price:6990,slots:c.slots.map(s=>s.id),available:true},
  ...c.slots.map(s=>({id:s.id, name:c.name+' · '+s.month+' 月', kind:'month',price:singlePrice,slots:[s.id],available:true})),
]);
export function extendRights(ids) {
  const rights = new Set(ids);
  for(const c of annuals) if(rights.has(c.source)) for(const s of c.slots) rights.add(s.id);
  return [...rights];
}

// Resolve and price the exact outstanding months on both client and server.
export function selection(catalog,id) {
  if(typeof id!=='string'||!/^pick-[a-z0-9-]+-[01]{12}$/.test(id)) return;
  const c=catalog.collections.find(x=>x.id===id.slice(5,-13));
  if(!c) return;
  const mask=id.slice(-12);
  const selected=c.slots.filter((s,i)=>mask[i]==='1');
  if(!selected.length||selected.some(s=>catalog.rights.includes(s.id))) return;
  const byId=new Map(catalog.products.filter(p=>p.available).map(p=>[p.id,p]));
  if(selected.some(s=>!byId.has(s.id))) return;
  const whole=byId.get(c.id);
  const complete=whole&&c.slots.every((s,i)=>mask[i]==='1'||catalog.rights.includes(s.id));
  const sum=selected.reduce((total,s)=>total+byId.get(s.id).price,0);
  const price=complete?Math.min(sum,Math.round(whole.price*selected.length/12)):sum;
  return {id,name:c.name+' · '+(complete?'补齐全年':selected.map(s=>s.month).join('、')+' 月'),
    price,kind:'selection',slots:selected.map(s=>s.id),available:true};
}
export function choiceId(c, selected) {
  return 'pick-'+c.id+'-'+c.slots.map(s=>selected.includes(s.id)?1:0).join('');
}
