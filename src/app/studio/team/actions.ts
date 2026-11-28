"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireManager } from "@/features/studio/session";
import { sendTeamInvite } from "@/features/studio/TeamInvite";
import {makerPermissions} from '@/features/studio/permissions';

function message(code: string): never {
  redirect("/studio/team?notice=" + code);
}

function emailFrom(form: FormData) {
  const value = String(form.get("email") ?? "").trim();
  if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) message("email");
  return value;
}

export async function inviteMember(form: FormData) {
  await requireManager();
  const email = emailFrom(form);
  let result: Awaited<ReturnType<typeof sendTeamInvite>>;
  try {
    result = await sendTeamInvite(email);
  } catch {
    message("mail-error");
  }
  message(result);
}

export async function grantMaker(form: FormData) {
  const { supabase } = await requireManager();
  const id = String(form.get('id') ?? '');
  if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) || form.get('confirmed') !== 'yes') message('grant-error');
  const { error } = await supabase.rpc("roomlet_grant_maker_by_id", { p_user_id: id });
  if (error?.code === "P0002") message("missing");
  if (error) message("grant-error");
  revalidatePath("/studio/team");
  message("granted");
}

export type TeamAccount = {user_id:string;email:string|null;display_name:string;member_role:string;telegram_id:string|null;telegram_username:string|null};
export type TeamLookup = {error?:string;accounts?:TeamAccount[]};
export async function findTeamAccount(_previous:TeamLookup, form:FormData):Promise<TeamLookup> {
  const {supabase} = await requireManager();
  const identifier = String(form.get('identifier') ?? '').trim();
  if (!identifier || identifier.length > 254) return {error:'Укажите Roomlet ID, Telegram ID или подтверждённую почту.'};
  const {data,error} = await supabase.rpc('roomlet_find_team_account',{p_identifier:identifier});
  if (error) return {error:'Не удалось найти участника. Попробуйте ещё раз.'};
  if (!data?.length) return {error:'Участник не найден. Попросите его скопировать идентификатор из настроек профиля.'};
  return {accounts:data};
}

export async function revokeMaker(form: FormData) {
  const { supabase } = await requireManager();
  const id = String(form.get("id") ?? "");
  if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) message("revoke-error");
  const { error } = await supabase.rpc("roomlet_revoke_maker", { p_user_id: id });
  if (error) message("revoke-error");
  revalidatePath("/studio/team");
  message("revoked");
}

export type AccessResult={error?:string;success?:boolean};
export async function changeMemberAccess(_previous:AccessResult,form:FormData):Promise<AccessResult>{
  const {supabase,user}=await requireManager();
  const id=String(form.get('id')??''),role=String(form.get('role')??''),expected=String(form.get('expected')??'');
  const permissions=form.getAll('permissions').map(String);
  if(!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)||!['admin','maker','customer'].includes(role)||permissions.some(p=>!makerPermissions.includes(p as typeof makerPermissions[number]))||form.get('confirmed')!=='yes')return {error:'Проверьте выбранный уровень доступа и подтвердите изменение.'};
  const {error}=await supabase.rpc('roomlet_change_member_access',{p_user_id:id,p_role:role,p_permissions:role==='maker'?permissions:[],p_expected_role:expected,p_version:String(form.get('version')??'')||null});
  if(error)return {error:error.code==='40001'?'Доступ уже изменён. Обновите страницу.':'Не удалось изменить доступ. Проверьте права и повторите попытку.'};
  revalidatePath('/studio','layout');revalidatePath('/profile');
  redirect(id===user.id&&role!=='admin'?(role==='customer'?'/profile':'/studio'):'/studio/team?notice=updated');
}
