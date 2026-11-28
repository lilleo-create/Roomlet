export type StudioRole = 'owner' | 'admin' | 'maker' | 'customer';
export const makerPermissions = ['products','orders','customers','calendar'] as const;
export type MakerPermission = typeof makerPermissions[number];
export const permissionLabels = {products:'Управление изделиями',orders:'Управление заказами',customers:'Общение с покупателями',calendar:'Производственный календарь',finances:'Финансы и платежи',analytics:'Аналитика',settings:'Настройки мастерской',team:'Управление командой'};
export type Permission = keyof typeof permissionLabels;
export const teamRoleLabels:Record<StudioRole,string> = {owner:'Владелец',admin:'Администратор',maker:'Мастер',customer:'Покупатель'};
export const isManager = (role:string) => role==='owner'||role==='admin';
export function canAccess(role:string, permissions:readonly string[], permission:Permission) {
  return isManager(role)||(role==='maker'&&permissions.includes(permission)&&makerPermissions.includes(permission as MakerPermission));
}
