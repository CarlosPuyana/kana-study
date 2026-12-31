begin;
create or replace function public.get_leaderboard_v2()
returns table ("position" bigint, username text, display_name text, study_seconds bigint, medal_count bigint, is_current_user boolean, vocabulary_streak bigint)
language sql stable security definer set search_path = ''
as $$
  with days as (
    select distinct user_id, spain_day
    from public.completed_sessions
    where module = 'vocabulary'
      and completed_at between timestamptz '2026-12-31 19:16:28.157761+00' and now()
      and (payload->>'exercisesCompleted') ~ '^[1-9][0-9]*$'
      and spain_day <= (now() at time zone 'Europe/Madrid')::date
      and auth.uid() is not null
  ), numbered as (
    select user_id, spain_day, max(spain_day) over (partition by user_id) as latest,
      row_number() over (partition by user_id order by spain_day desc) as n
    from days
  ), streaks as (
    select user_id, count(*) as days
    from numbered
    where latest >= (now() at time zone 'Europe/Madrid')::date - 1
      and latest - spain_day = n - 1
    group by user_id
  )
  select r.*, coalesce(s.days, 0)
  from public.get_leaderboard_v1() r
  join public.profiles p on p.username = r.username
  left join streaks s on s.user_id = p.id
  where auth.uid() is not null
  order by r.study_seconds desc, r.username;
$$;
revoke all on function public.get_leaderboard_v2() from public, anon;
grant execute on function public.get_leaderboard_v2() to authenticated;
commit;
