'use server';
import {revalidatePath} from 'next/cache';
import {createRoomletClient} from '@/lib/supabase/server';
import {requirePermission} from '@/features/studio/session';
import {flushTelegramSafely} from '@/lib/telegram/communications.server';
import {projectError} from './model';
export async function submitProject(data:Record<string,unknown>,key:string){const db=await createRoomletClient();const r=await db.rpc('roomlet_submit_custom',{p_key:key,p_data:data});if(r.error)return {error:projectError(r.error.message)};revalidatePath('/custom');revalidatePath('/profile/projects');revalidatePath('/studio/projects');return {id:r.data as string};}
export async function changeProject(id:string,action:string,version:number,data:Record<string,unknown>,key:string){if(['offer','convert'].includes(action))await requirePermission('customers');const db=await createRoomletClient();const r=await db.rpc('roomlet_custom_action',{p_request:id,p_action:action,p_version:version,p_data:data,p_key:key});if(r.error)return {error:projectError(r.error.message)};revalidatePath('/custom');revalidatePath('/profile/projects');if(action==='offer')await flushTelegramSafely();revalidatePath('/studio','layout');return {id:r.data as string};}
