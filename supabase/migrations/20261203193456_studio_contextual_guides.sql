begin;

create table public.studio_guide_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  guide_id text not null check (guide_id ~ '^[a-z][a-z0-9-]{0,47}$'),
  status text not null check (status in ('completed', 'skipped')),
  primary key (user_id, guide_id)
);

alter table public.studio_guide_progress enable row level security;
revoke all on public.studio_guide_progress from public, anon, authenticated;
grant select, insert on public.studio_guide_progress to authenticated;
grant update (status) on public.studio_guide_progress to authenticated;

create policy studio_guide_read on public.studio_guide_progress for select to authenticated
  using (user_id = (select auth.uid()) and (select roomlet_private.is_staff()));
create policy studio_guide_insert on public.studio_guide_progress for insert to authenticated
  with check (user_id = (select auth.uid()) and (select roomlet_private.is_staff()));
create policy studio_guide_update on public.studio_guide_progress for update to authenticated
  using (user_id = (select auth.uid()) and (select roomlet_private.is_staff()))
  with check (user_id = (select auth.uid()) and (select roomlet_private.is_staff()));

commit;
