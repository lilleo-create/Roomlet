'use client';
import {useClock} from '@/features/booking/useClock';
export function HistoryTime({value}:{value:string}){
  const clock=useClock();
  return <time dateTime={value}>{clock?new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:clock.timeZone}).format(new Date(value)):'—'}</time>;
}
