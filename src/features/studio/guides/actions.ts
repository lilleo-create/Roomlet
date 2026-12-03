'use server';

import {requireAccountStaff} from '../session';
import {guideProgressWrite} from './model';

export async function saveGuideProgress(expectedAccount: string, id: string, status: string) {
  const account = await requireAccountStaff('not-found');
  const row = guideProgressWrite(account,expectedAccount,id,status);
  if (!row) return account.user.id !== expectedAccount ? 'account-changed' : false;
  const inserted = await account.supabase.from('studio_guide_progress')
    .upsert(row, {onConflict: 'user_id,guide_id', ignoreDuplicates: true})
    .select('guide_id').maybeSingle();
  if (inserted.error) return false;
  if (inserted.data) return true;
  const updated = await account.supabase.from('studio_guide_progress').update({status:row.status})
    .eq('user_id', row.user_id).eq('guide_id', row.guide_id).select('guide_id').single();
  return !updated.error;
}
