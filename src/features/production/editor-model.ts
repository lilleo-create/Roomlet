export function editableMinutes(day:{free:number;overload:number},own:{minutes:number;actual_minutes:number}[]){
 return Math.max(0,day.free-day.overload+own.reduce((sum,a)=>sum+Math.max(0,a.minutes-a.actual_minutes),0));
}
