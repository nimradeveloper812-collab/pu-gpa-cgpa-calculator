begin;

create table if not exists public.gpa_records (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null,
  record jsonb not null check (
    jsonb_typeof(record) = 'object' and record ? 'semesters'
    and jsonb_typeof(record->'semesters') = 'array'
    and jsonb_array_length(record->'semesters') = 8
    and octet_length(record::text) <= 524288
  )
);

alter table public.gpa_records enable row level security;
revoke all on public.gpa_records from public, anon, authenticated;
grant select, insert, update (revision, record) on public.gpa_records to authenticated;

drop policy if exists own_records on public.gpa_records;
create policy own_records on public.gpa_records for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;
