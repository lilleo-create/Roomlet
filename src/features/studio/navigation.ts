import {canAccess,type Permission} from './permissions.ts';
export type NavigationSection='today'|'calendar'|'orders'|'products'|'more';
export function studioSections(role:string,permissions:readonly string[]):NavigationSection[]{
 return (['today','calendar','orders','products','more'] as const).filter(id=>id==='today'||id==='more'||canAccess(role,permissions,id as Permission));
}
export function activeStudioSection(section:string):string{return ['settings','team','messages','analytics','integrations'].includes(section)?'more':section;}
