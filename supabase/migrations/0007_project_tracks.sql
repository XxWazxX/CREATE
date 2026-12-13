-- ---------------------------------------------------------------------------
-- A prod in several projects.
-- tracks.project_id stays the prod's main project; this table holds the other
-- projects it also appears in, each with its own place in that project's order.
-- ---------------------------------------------------------------------------

create table if not exists public.project_tracks (
  project_id uuid not null references public.projects (id) on delete cascade,
  track_id   uuid not null references public.tracks (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position   double precision,
  created_at timestamptz not null default now(),
  primary key (project_id, track_id)
);

create index if not exists project_tracks_track_idx on public.project_tracks (track_id);

alter table public.project_tracks enable row level security;

drop policy if exists "own project_tracks" on public.project_tracks;
create policy "own project_tracks" on public.project_tracks
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
    and exists (select 1 from public.tracks t where t.id = track_id and t.user_id = (select auth.uid()))
  );

-- Trashing a project no longer trashes prods that also live in another (live) project:
-- such a prod moves its main project there and keeps the trashed one as an extra place,
-- so restoring the project brings it back in.
create or replace function public.trash_project(p_project_id uuid)
returns void language plpgsql as $$
declare
  ts timestamptz := now();
  tree uuid[];
begin
  with recursive t as (
    select id from public.projects where id = p_project_id
    union all
    select p.id from public.projects p join t on p.parent_id = t.id
  )
  select array_agg(id) into tree from t;

  create temporary table _swap on commit drop as
  select distinct on (tr.id)
    tr.id as track_id, tr.user_id, tr.project_id as old_pid, tr.position as old_pos,
    pt.project_id as new_pid, pt.position as new_pos
  from public.tracks tr
  join public.project_tracks pt on pt.track_id = tr.id
  join public.projects p on p.id = pt.project_id
  where tr.project_id = any (tree) and tr.deleted_at is null
    and not (pt.project_id = any (tree)) and p.deleted_at is null
  order by tr.id, pt.created_at;

  delete from public.project_tracks pt using _swap s
  where pt.project_id = s.new_pid and pt.track_id = s.track_id;

  insert into public.project_tracks (project_id, track_id, user_id, position)
  select old_pid, track_id, user_id, old_pos from _swap
  on conflict do nothing;

  update public.tracks tr set project_id = s.new_pid, position = s.new_pos
  from _swap s where tr.id = s.track_id;

  drop table _swap;

  update public.projects set deleted_at = ts where id = any (tree) and deleted_at is null;

  update public.tracks set deleted_at = ts
  where project_id = any (tree) and deleted_at is null;
end $$;

notify pgrst, 'reload schema';
