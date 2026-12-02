export function editableMinutes(day:{free:number;overload:number},own:{minutes:number;actual_minutes:number}[]){
 return Math.max(0,day.free-day.overload+own.reduce((sum,a)=>sum+Math.max(0,a.minutes-a.actual_minutes),0));
}
export function changeAllocation(rows:{day:string;minutes:number}[],day:string,value:number,max:number){
 return [...rows.filter(r=>r.day!==day),{day,minutes:Math.max(0,Math.min(max,Math.round(value)))}].filter(r=>r.minutes>0).sort((a,b)=>a.day.localeCompare(b.day));
}
export function paymentReservationExpired(rows:{state:string;expires_at:string|null;released_reason?:string|null;updated_at?:string}[],paymentDue:string|null,paid:number,now:number){
 if(paid!==0||!paymentDue||Date.parse(paymentDue)>now||rows.some(a=>['confirmed','done'].includes(a.state)||a.state==='held'&&Date.parse(a.expires_at??'')>now))return false;
 const latest=rows.map(a=>a.updated_at??'').sort().at(-1);
 return rows.some(a=>a.updated_at===latest&&a.released_reason==='payment_timeout'||a.state==='held'&&a.expires_at===paymentDue&&Date.parse(a.expires_at)<=now);
}
