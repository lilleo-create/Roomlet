export const defaultBusiness = {
  workshop:{name:'Roomlet',description:'',territory:'Москва и Московская область',currency:'RUB'},
  orders:{enabled:false,ready:false,made:false,custom:false,reserve_hours:null as number|null,payment_hours:null as number|null,sketch:true},
  payment:{ready_percent:100,made_percent:50,custom_percent:null as number|null,instructions:''},
  delivery:{courier:true,pickup:true,zone:'Москва и Московская область',city:'Москва',address:'',instructions:''},
  communications:{telegram:'',email:'',response_hours:''},
  notifications:{telegram:false,email:false,orders:false,payments:false,deadlines:false},
};
export type Business=typeof defaultBusiness;
export type Section=keyof Business|'schedule'|'calendar';
export type Schedule={timezone:string;buffer:number;days:{weekday:number;minutes:number;preferred_minutes:number;windows?:{start:string;end:string}[]|null}[]};
export function capacity(days:number[],buffer:number) {
  const work=days.reduce((a,b)=>a+b,0),available=days.reduce((a,b)=>a+Math.max(0,b-buffer),0);
  return {work,reserve:work-available,capacity:available};
}
export function validateSection(section:string,input:unknown,commerceReleased=false):Record<string,unknown> {
  if(!input || typeof input!=='object' || Array.isArray(input))throw Error('Проверьте введённые значения.');
  const p=input as Record<string,unknown>;
  const text=(key:string,max:number,required=false)=>{if(typeof p[key]!=='string'||String(p[key]).length>max||required&&!String(p[key]).trim())throw Error('Проверьте текстовые поля.');};
  const bool=(...keys:string[])=>{if(keys.some(k=>typeof p[k]!=='boolean'))throw Error('Проверьте переключатели.');};
  const integer=(key:string,min:number,max:number,nullable=false)=>{if(nullable&&p[key]===null)return;if(!Number.isInteger(p[key])||Number(p[key])<min||Number(p[key])>max)throw Error('Проверьте числовые значения.');};
  if(section==='schedule') {
    if(typeof p.timezone!=='string')throw Error('Выберите часовой пояс.');
    new Intl.DateTimeFormat('ru',{timeZone:p.timezone});integer('buffer',0,1440);
    if(!Array.isArray(p.days)||p.days.length!==7)throw Error('Укажите семь дней.');
    const seen=new Set();
    for(const d of p.days){if(!d||!Number.isInteger(d.weekday)||d.weekday<1||d.weekday>7||seen.has(d.weekday)||!Number.isInteger(d.minutes)||d.minutes<0||d.minutes>1440||!Number.isInteger(d.preferred_minutes)||d.preferred_minutes<1||d.preferred_minutes>1440)throw Error('Проверьте часы каждого дня.');seen.add(d.weekday);
      if(d.windows!=null){if(!Array.isArray(d.windows)||d.windows.length>8)throw Error('Проверьте рабочие интервалы.');let total=0,previous=0;for(const w of [...d.windows].sort((a,b)=>a.start.localeCompare(b.start))){const time=(v:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v)?Number(v.slice(0,2))*60+Number(v.slice(3)):NaN;const a=time(w.start),b=time(w.end);if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||a<previous)throw Error('Проверьте рабочие интервалы.');previous=b;total+=b-a;}if(total<d.minutes)throw Error('Интервалы короче дневного лимита часов.');}
    }
    return p;
  }
  if(!Object.hasOwn(defaultBusiness,section))throw Error('Выберите раздел настроек.');
  const expected=Object.keys(defaultBusiness[section as keyof Business]);
  if(Object.keys(p).length!==expected.length||expected.some(k=>!Object.hasOwn(p,k)))throw Error('Обновите страницу настроек.');
  switch(section){
    case 'workshop':text('name',100,true);text('description',2000);text('territory',300,true);if(!Intl.supportedValuesOf('currency').includes(String(p.currency)))throw Error('Выберите валюту.');break;
    case 'orders':bool('enabled','ready','made','custom','sketch');if(p.enabled&&!commerceReleased)throw Error('Приём заказов ещё не подключён.');integer('reserve_hours',1,720,true);integer('payment_hours',1,720,true);break;
    case 'payment':if(p.ready_percent!==100||p.made_percent!==50)throw Error('Для готовых изделий — 100%, для изготовления — 50%.');integer('custom_percent',1,100,true);text('instructions',2000);break;
    case 'delivery':bool('courier','pickup');text('zone',300,true);text('city',100);text('address',1000);text('instructions',2000);break;
    case 'communications':text('telegram',32);if(p.telegram!==''&&!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(String(p.telegram)))throw Error('Проверьте Telegram username.');text('email',254);if(p.email!==''&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(p.email)))throw Error('Проверьте почту поддержки.');text('response_hours',500);break;
    case 'notifications':bool('telegram','email','orders','payments','deadlines');break;
  }
  return p;
}
