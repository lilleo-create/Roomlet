/** Presentation only. Authorization always uses the owned UUID and current permissions. */
export function orderNumber(value:number|string|bigint){return publicNumber('RL',value);}
export function projectNumber(value:number|string|bigint){return publicNumber('RP',value);}
function publicNumber(prefix:string,value:number|string|bigint){
 const digits=String(value);if(!/^[1-9]\d*$/.test(digits))throw Error('Invalid public number');
 return prefix+'-'+digits.padStart(5,'0');
}
