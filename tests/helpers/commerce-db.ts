import {PGlite} from '@electric-sql/pglite';
import {readFile,readdir} from 'node:fs/promises';
export async function commerceDb(stopBefore?:string){const db=new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}', banned_until timestamptz,
      encrypted_password text, recovery_token text, confirmation_token text, email_change text,
      email_change_token_current text, email_change_token_new text, email_change_confirm_status int,
      reauthentication_token text);
    create table auth.identities(id uuid primary key default gen_random_uuid(), user_id uuid references auth.users,
      provider text, provider_id text, identity_data jsonb default '{}', updated_at timestamptz default now(), unique(provider,provider_id));
    create table auth.sessions(id uuid primary key default gen_random_uuid(),user_id uuid references auth.users,created_at timestamptz default now());
    create table auth.refresh_tokens(id bigint generated always as identity,user_id varchar,revoked boolean default false,session_id uuid);
    create table auth.one_time_tokens(id uuid primary key default gen_random_uuid(),user_id uuid);
    create table auth.flow_state(id uuid primary key default gen_random_uuid(),user_id uuid);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    create policy existing_read on storage.objects for select to anon, authenticated using (true);
    grant usage on schema auth,storage to anon,authenticated;
    grant select,insert,update,delete on storage.objects to anon,authenticated;
  `);
  for (const file of (await readdir("supabase/migrations")).filter(name => name.endsWith(".sql")).sort()) {
    if(file===stopBefore)break;
    await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
  }
return db;}
