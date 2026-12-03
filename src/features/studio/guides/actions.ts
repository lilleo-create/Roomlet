'use server';

import {requireAccountStaff} from '../session';
import {canUseGuide, isGuideId} from './model';

export async function saveGuideProgress(id: string, status: string) {
  const {supabase, user, role, permissions} = await requireAccountStaff('not-found');
  if (!isGuideId(id) || (status !== 'completed' && status !== 'skipped') || !canUseGuide(id, role, permissions)) {
    return false;
  }
  const inserted = await supabase.from('studio_guide_progress')
    .upsert({user_id: user.id, guide_id: id, status}, {onConflict: 'user_id,guide_id', ignoreDuplicates: true})
    .select('guide_id').maybeSingle();
  if (inserted.error) return false;
  if (inserted.data) return true;
  const updated = await supabase.from('studio_guide_progress').update({status})
    .eq('user_id', user.id).eq('guide_id', id).select('guide_id').single();
  return !updated.error;
}
