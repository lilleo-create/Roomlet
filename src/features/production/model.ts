export type CapacityDay={day:string;work:number;buffer:number;held:number;confirmed:number;appointments:number;free:number;overload:number;blocked:boolean;personal?:number};
export type Allocation={id:string;job_id:string;item_id:string|null;can_edit_plan:boolean;can_open_order:boolean;maker_id:string;work_date:string;minutes:number;actual_minutes:number;state:'held'|'confirmed'|'released'|'done';title:string;order_id:string|null;number:number|null;planned_minutes:number;job_actual_minutes:number;ready_date:string|null};
export type Appointment={id:string;customer_id:string;maker_id:string;order_id:string|null;client_name?:string;kind:'consultation'|'sketch'|'pickup';topic:string;contact:string;starts_at:string;ends_at:string;timezone:string;status:'confirmed'|'cancelled'|'completed'|'no_show';version:number};
export type CalendarData={days:CapacityDay[];allocations:Allocation[];appointments:Appointment[];blocks?:import('../studio/workshop').Block[]};
export type Slot={starts_at:string;ends_at:string};
export type Window={weekday:number;start:string;end:string};
export type BookingConfig={enabled:boolean;maker_id:string|null;duration:number;daily_limit:number|null;min_lead_minutes:number|null;windows:Window[];pickup_windows:Window[]};
export const defaultBooking:BookingConfig={enabled:false,maker_id:null,duration:30,daily_limit:null,min_lead_minutes:null,windows:[],pickup_windows:[]};
export const appointmentNames={consultation:'Обсуждение проекта',sketch:'Обсуждение эскиза',pickup:'Самовывоз'};
export const appointmentStatuses={confirmed:'Подтверждено',cancelled:'Отменено',completed:'Завершено',no_show:'Не состоялось'};
export const hours=(minutes:number)=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(minutes/60)+' ч';
export function calendarError(message:string){
 if(/Configure work windows/.test(message))return 'Сначала укажите рабочие интервалы в настройках графика.';
 if(/Work windows shorter/.test(message))return 'Рабочие интервалы короче дневного лимита часов.';
 if(/Production plan/.test(message))return 'Сначала распределите часы изготовления в плане производства.';
 if(/Slot unavailable/.test(message))return 'Это время уже занято или недоступно. Выберите другой слот.';
 if(/capacity/.test(message))return 'В расписании недостаточно времени. Обновите календарь и измените распределение.';
 if(/Review future|scheduled/.test(message))return 'Есть будущие записи. Сначала согласуйте и перенесите их.';
 if(/upcoming consultation/.test(message))return 'У вас уже есть предстоящая консультация. Можно перенести её.';
 if(/Verified account/.test(message))return 'Для записи войдите через Telegram или подтвердите почту.';
 if(/Too many/.test(message))return 'Слишком много изменений. Повторите немного позже.';
 if(/Allocation total/.test(message))return 'Сумма распределённых минут должна совпадать с планом.';
 if(/access|required/.test(message))return 'Проверьте доступ и заполнение обязательных полей.';
 return 'Не удалось сохранить. Обновите страницу и проверьте выбранные значения.';
}

export function combineCalendars(calendars:CalendarData[]):CalendarData{
 const days=new Map<string,CapacityDay>();
 for(const c of calendars)for(const d of c.days){const prev=days.get(d.day);if(!prev){days.set(d.day,{...d});continue;}days.set(d.day,{day:d.day,work:prev.work+d.work,buffer:prev.buffer+d.buffer,held:prev.held+d.held,confirmed:prev.confirmed+d.confirmed,appointments:prev.appointments+d.appointments,free:prev.free+d.free,overload:prev.overload+d.overload,personal:(prev.personal??0)+(d.personal??0),blocked:prev.blocked&&d.blocked});}
 return {days:[...days.values()].sort((a,b)=>a.day.localeCompare(b.day)),allocations:[...new Map(calendars.flatMap(c=>c.allocations).map(a=>[a.id,a])).values()],appointments:[...new Map(calendars.flatMap(c=>c.appointments).map(a=>[a.id,a])).values()],blocks:[...new Map(calendars.flatMap(c=>c.blocks??[]).map(b=>[b.id,b])).values()]};
}
