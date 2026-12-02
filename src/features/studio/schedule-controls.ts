import type {Schedule} from './settings-model.ts';

export function hasIndividualHours(value:Schedule){
  return new Set(value.days.filter(d=>d.minutes>0).map(d=>d.minutes)).size>1;
}

// Only an explicit hours edit changes capacity. Exact windows and days off survive.
export function setWorkingHours(value:Schedule,minutes:number,weekday?:number):Schedule{
  return {...value,days:value.days.map(d=>d.minutes>0&&(weekday===undefined||d.weekday===weekday)?{...d,minutes,preferred_minutes:minutes}:d)};
}
