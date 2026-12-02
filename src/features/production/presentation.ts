import type {CapacityDay} from './model.ts';
export function zoneLabel(zone:string){return zone==='Europe/Moscow'?'МСК':zone;}
export function summarizeDays(days:readonly CapacityDay[]){
 const s=days.reduce((a,d)=>({capacity:a.capacity+(d.blocked?0:Math.max(0,d.work-d.buffer-(d.personal??0))),planned:a.planned+d.confirmed+d.appointments+d.held,held:a.held+d.held,free:a.free+d.free,overload:a.overload+d.overload}),{capacity:0,planned:0,held:0,free:0,overload:0});
 return {...s,percent:s.capacity?Math.round(s.planned/s.capacity*100):0};
}
export function periodLabel(from:string,to:string){
 const format=(day:string,year:boolean)=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',...(year?{year:'numeric' as const}:{}),timeZone:'UTC'}).format(new Date(day+'T12:00:00Z')).replace(/ г\.$/,'');
 return format(from,from.slice(0,4)!==to.slice(0,4))+' – '+format(to,from.slice(0,4)!==to.slice(0,4));
}
export function selectedDayLabel(day:string){return new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));}
