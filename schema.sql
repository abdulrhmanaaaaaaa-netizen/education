-- تعليم | قاعدة بيانات Supabase
-- شغّل هذا الملف كاملًا مرة واحدة من Supabase Dashboard > SQL Editor.
-- يستخدم RLS، ولا يمنح المتصفح صلاحية تعديل النقاط أو الأدوار.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table if not exists public.teacher_invites (
  email text primary key,
  display_name text not null,
  gender text not null check (gender in ('male','female')),
  subject_id text not null default 'arabic',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.teacher_invites enable row level security;
revoke all on public.teacher_invites from anon, authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default 'طالب جديد',
  gender text check (gender is null or gender in ('male','female')),
  role text not null default 'student' check (role in ('student','teacher','developer')),
  classroom text not null default '',
  subject_id text not null default 'arabic',
  avatar text not null default '',
  bio text not null default '',
  points bigint not null default 0 check (points >= 0),
  xp bigint not null default 0 check (xp >= 0),
  streak integer not null default 0 check (streak >= 0),
  last_practice_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles alter column gender drop not null;
alter table public.teacher_invites alter column gender set not null;

create table if not exists public.teacher_questions (
  id uuid primary key default gen_random_uuid(),
  question_key text not null unique,
  subject_id text not null,
  lesson_id text not null,
  payload jsonb not null,
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.teacher_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint teacher_messages_no_self check (sender_id <> receiver_id)
);

create table if not exists public.ai_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title text not null default 'محادثة سراج',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.ai_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  role text not null check (role in ('user','assistant')),
  content text not null check (char_length(content) between 1 and 10000),
  created_at timestamptz not null default now()
);

create table if not exists public.practice_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id text not null,
  solved integer not null check (solved between 1 and 100),
  correct integer not null check (correct between 0 and solved),
  wrong integer not null check (wrong between 0 and solved),
  points_earned integer not null default 0,
  xp_earned integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists profiles_role_gender_idx on public.profiles(role, gender);
create index if not exists teacher_questions_subject_lesson_idx on public.teacher_questions(subject_id, lesson_id) where is_active = true;
create index if not exists teacher_messages_sender_created_idx on public.teacher_messages(sender_id, created_at desc);
create index if not exists teacher_messages_receiver_created_idx on public.teacher_messages(receiver_id, created_at desc);
create index if not exists ai_threads_user_updated_idx on public.ai_threads(user_id, updated_at desc);
create index if not exists ai_messages_thread_created_idx on public.ai_messages(thread_id, created_at);
create index if not exists practice_attempts_user_created_idx on public.practice_attempts(user_id, created_at desc);

-- دوال داخل schema غير مكشوف للـ Data API لتجنّب سياسات RLS العودية.
create or replace function private.current_role()
returns text
language sql stable security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) limit 1;
$$;

create or replace function private.current_gender()
returns text
language sql stable security definer
set search_path = ''
as $$
  select p.gender from public.profiles p where p.id = (select auth.uid()) limit 1;
$$;

create or replace function private.is_developer()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select p.role = 'developer' from public.profiles p where p.id = (select auth.uid()) limit 1), false);
$$;

create or replace function private.is_staff()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select p.role in ('teacher','developer') from public.profiles p where p.id = (select auth.uid()) limit 1), false);
$$;

create or replace function private.can_view_profile(target_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles me
    join public.profiles target on target.id = target_id
    where me.id = (select auth.uid())
      and (
        me.id = target.id
        or me.role = 'developer'
        or (
          me.gender = target.gender
          and (
            (me.role = 'student' and target.role = 'teacher')
            or (me.role = 'teacher' and target.role = 'student')
          )
        )
      )
  );
$$;

create or replace function private.can_teacher_message(sender uuid, receiver uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles a
    join public.profiles b on b.id = receiver
    where a.id = sender
      and a.gender = b.gender
      and (
        (a.role = 'student' and b.role = 'teacher')
        or (a.role = 'teacher' and b.role = 'student')
        or (a.role = 'developer' and b.role in ('teacher','student'))
        or (b.role = 'developer' and a.role in ('teacher','student'))
      )
  );
$$;

grant execute on function private.current_role() to authenticated;
grant execute on function private.current_gender() to authenticated;
grant execute on function private.is_developer() to authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.can_view_profile(uuid) to authenticated;
grant execute on function private.can_teacher_message(uuid,uuid) to authenticated;

-- إنشاء ملف الطالب/المعلم تلقائيًا عند إنشاء حساب Supabase Auth.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  invited public.teacher_invites%rowtype;
  chosen_role text := 'student';
  chosen_gender text;
  chosen_name text;
  chosen_classroom text;
  chosen_subject text := 'arabic';
begin
  select * into invited
  from public.teacher_invites
  where lower(email) = lower(new.email) and active = true
  limit 1;

  if lower(new.email) = 'haider.a.h.g.1@gmail.com' then
    chosen_role := 'developer';
  elsif found then
    chosen_role := 'teacher';
    chosen_subject := invited.subject_id;
  end if;

  chosen_gender := case when chosen_role = 'teacher' then invited.gender else new.raw_user_meta_data ->> 'gender' end;
  if chosen_gender not in ('male','female') then chosen_gender := null; end if;

  chosen_name := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1));
  chosen_classroom := coalesce(nullif(trim(new.raw_user_meta_data ->> 'classroom'), ''), '');

  insert into public.profiles as current_profile (
    id, email, full_name, gender, role, classroom, subject_id, points
  ) values (
    new.id,
    lower(new.email),
    chosen_name,
    chosen_gender,
    chosen_role,
    chosen_classroom,
    chosen_subject,
    case when chosen_role = 'developer' then 9223372036854775807 else 0 end
  )
  on conflict (id) do update set
    email = excluded.email,
    role = case when excluded.email = 'haider.a.h.g.1@gmail.com' then 'developer' else current_profile.role end,
    points = case when excluded.email = 'haider.a.h.g.1@gmail.com' then 9223372036854775807 else current_profile.points end,
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_ta3leem on auth.users;
create trigger on_auth_user_created_ta3leem
after insert on auth.users
for each row execute procedure public.handle_new_auth_user();

-- ترحيل الحسابات الموجودة مسبقًا التي أُنشئت قبل تركيب المنصة.
insert into public.profiles (id, email, full_name, gender, role, classroom, subject_id, points)
select
  u.id,
  lower(u.email),
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), split_part(u.email, '@', 1)),
  case when inv.email is not null then inv.gender
       when (u.raw_user_meta_data ->> 'gender') in ('male','female') then (u.raw_user_meta_data ->> 'gender')
       else null end,
  case when lower(u.email) = 'haider.a.h.g.1@gmail.com' then 'developer'
       when inv.email is not null then 'teacher' else 'student' end,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'classroom'), ''), ''),
  coalesce(inv.subject_id, 'arabic'),
  case when lower(u.email) = 'haider.a.h.g.1@gmail.com' then 9223372036854775807 else 0 end
from auth.users u
left join public.teacher_invites inv on lower(inv.email) = lower(u.email) and inv.active = true
where u.email is not null
  and not exists (select 1 from public.profiles p where p.id = u.id)
on conflict (id) do nothing;

-- بعض الحسابات القديمة (مثل Google OAuth) قد لا يكون لها جنس في metadata.
-- تختار المجموعة مرة واحدة بعد الدخول، ولا يمكن تغييرها من الواجهة بعد ذلك.
create or replace function public.set_my_gender(p_gender text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_gender not in ('male','female') then raise exception 'اختيار الجنس غير صالح.'; end if;
  update public.profiles
  set gender = p_gender, updated_at = now()
  where id = (select auth.uid()) and gender is null;
  if not found then raise exception 'تم تحديد المجموعة لهذا الحساب بالفعل أو أن الملف غير موجود.'; end if;
end;
$$;
revoke all on function public.set_my_gender(text) from public, anon;
grant execute on function public.set_my_gender(text) to authenticated;

-- حماية الجداول: لا تعديل للنقاط أو الدور أو الجنس من المتصفح.
alter table public.profiles enable row level security;
alter table public.teacher_questions enable row level security;
alter table public.teacher_messages enable row level security;
alter table public.ai_threads enable row level security;
alter table public.ai_messages enable row level security;
alter table public.practice_attempts enable row level security;

revoke all on public.profiles from anon, authenticated;
grant select (id, full_name, gender, role, classroom, subject_id, avatar, bio, points, xp, streak, created_at) on public.profiles to authenticated;
grant update (full_name, classroom, bio, avatar, subject_id) on public.profiles to authenticated;
drop policy if exists profiles_select_allowed on public.profiles;
create policy profiles_select_allowed on public.profiles
for select to authenticated
using (private.can_view_profile(id));
drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
for update to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

revoke all on public.teacher_questions from anon, authenticated;
grant select, insert, update, delete on public.teacher_questions to authenticated;
drop policy if exists teacher_questions_read_active on public.teacher_questions;
create policy teacher_questions_read_active on public.teacher_questions
for select to authenticated
using (is_active = true or private.is_staff());
drop policy if exists teacher_questions_staff_insert on public.teacher_questions;
create policy teacher_questions_staff_insert on public.teacher_questions
for insert to authenticated
with check (private.is_staff() and created_by = (select auth.uid()));
drop policy if exists teacher_questions_staff_update on public.teacher_questions;
create policy teacher_questions_staff_update on public.teacher_questions
for update to authenticated
using (private.is_staff())
with check (private.is_staff());
drop policy if exists teacher_questions_staff_delete on public.teacher_questions;
create policy teacher_questions_staff_delete on public.teacher_questions
for delete to authenticated
using (private.is_staff());

revoke all on public.teacher_messages from anon, authenticated;
grant select, insert on public.teacher_messages to authenticated;
grant update (read_at) on public.teacher_messages to authenticated;
drop policy if exists teacher_messages_read_participant on public.teacher_messages;
create policy teacher_messages_read_participant on public.teacher_messages
for select to authenticated
using (
  (sender_id = (select auth.uid()) or receiver_id = (select auth.uid()))
  and private.can_teacher_message(sender_id, receiver_id)
);
drop policy if exists teacher_messages_insert_allowed on public.teacher_messages;
create policy teacher_messages_insert_allowed on public.teacher_messages
for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and private.can_teacher_message(sender_id, receiver_id)
);
drop policy if exists teacher_messages_mark_received on public.teacher_messages;
create policy teacher_messages_mark_received on public.teacher_messages
for update to authenticated
using (receiver_id = (select auth.uid()) and private.can_teacher_message(sender_id, receiver_id))
with check (receiver_id = (select auth.uid()) and private.can_teacher_message(sender_id, receiver_id));

revoke all on public.ai_threads from anon, authenticated;
grant select, insert, update, delete on public.ai_threads to authenticated;
drop policy if exists ai_threads_own_all on public.ai_threads;
create policy ai_threads_own_all on public.ai_threads
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));

revoke all on public.ai_messages from anon, authenticated;
grant select, insert, delete on public.ai_messages to authenticated;
drop policy if exists ai_messages_own_read on public.ai_messages;
create policy ai_messages_own_read on public.ai_messages
for select to authenticated
using (
  user_id = (select auth.uid())
  and exists (select 1 from public.ai_threads t where t.id = thread_id and t.user_id = (select auth.uid()))
);
drop policy if exists ai_messages_own_insert on public.ai_messages;
create policy ai_messages_own_insert on public.ai_messages
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (select 1 from public.ai_threads t where t.id = thread_id and t.user_id = (select auth.uid()))
);
drop policy if exists ai_messages_own_delete on public.ai_messages;
create policy ai_messages_own_delete on public.ai_messages
for delete to authenticated
using (user_id = (select auth.uid()));

revoke all on public.practice_attempts from anon, authenticated;
grant select on public.practice_attempts to authenticated;
drop policy if exists practice_attempts_own_read on public.practice_attempts;
create policy practice_attempts_own_read on public.practice_attempts
for select to authenticated
using (user_id = (select auth.uid()));

-- النقاط لا تُمنح من المتصفح مباشرة؛ هذه الدالة تتحقق من المستخدم وتنفذ الحساب في Postgres.
create or replace function public.record_practice_result(p_subject text, p_solved integer, p_correct integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  user_role text;
  new_points bigint;
  new_xp bigint;
  new_streak integer;
  point_delta integer;
  xp_delta integer;
begin
  if (select auth.uid()) is null then raise exception 'يلزم تسجيل الدخول.'; end if;
  if p_solved < 1 or p_solved > 100 or p_correct < 0 or p_correct > p_solved then
    raise exception 'بيانات نتيجة التدريب غير صحيحة.';
  end if;
  if (select count(*) from public.practice_attempts a where a.user_id = (select auth.uid()) and a.created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'تم الوصول إلى حد تسجيل النتائج المؤقت. حاول لاحقًا.';
  end if;

  select role into user_role from public.profiles where id = (select auth.uid());
  if user_role is null then raise exception 'ملف الحساب غير موجود.'; end if;
  if user_role not in ('student','developer') then raise exception 'حساب المعلم مخصص لإدارة المحتوى ولا يجمع نقاط الطلاب.'; end if;

  point_delta := (p_correct * 10) - ((p_solved - p_correct) * 3);
  xp_delta := p_correct * 10;

  if user_role = 'developer' then
    select points, xp, streak into new_points, new_xp, new_streak from public.profiles where id = (select auth.uid());
    insert into public.practice_attempts(user_id, subject_id, solved, correct, wrong, points_earned, xp_earned)
    values ((select auth.uid()), p_subject, p_solved, p_correct, p_solved - p_correct, 0, 0);
    return jsonb_build_object('points_delta',0,'xp_delta',0,'points',new_points,'xp',new_xp,'streak',new_streak,'developer',true);
  end if;

  update public.profiles
  set points = greatest(0, points + point_delta),
      xp = xp + xp_delta,
      streak = case
        when last_practice_date = current_date then streak
        when last_practice_date = current_date - 1 then streak + 1
        else 1
      end,
      last_practice_date = current_date,
      updated_at = now()
  where id = (select auth.uid())
  returning points, xp, streak into new_points, new_xp, new_streak;

  insert into public.practice_attempts(user_id, subject_id, solved, correct, wrong, points_earned, xp_earned)
  values ((select auth.uid()), p_subject, p_solved, p_correct, p_solved - p_correct, point_delta, xp_delta);

  return jsonb_build_object('points_delta',point_delta,'xp_delta',xp_delta,'points',new_points,'xp',new_xp,'streak',new_streak,'developer',false);
end;
$$;
revoke all on function public.record_practice_result(text,integer,integer) from public, anon;
grant execute on function public.record_practice_result(text,integer,integer) to authenticated;

create or replace function public.get_leaderboard()
returns table (user_id uuid, full_name text, points bigint, xp bigint, role text)
language sql stable security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.points, p.xp, p.role
  from public.profiles p
  where p.role in ('student','developer')
    and (
      private.is_developer()
      or p.gender = private.current_gender()
    )
  order by p.points desc
  limit 50;
$$;
revoke all on function public.get_leaderboard() from public, anon;
grant execute on function public.get_leaderboard() to authenticated;

-- إذا كان حساب المطوّر موجودًا قبل تشغيل هذا الملف، ارفع دوره مرة واحدة من SQL Editor.
update public.profiles
set role = 'developer', points = 9223372036854775807, updated_at = now()
where lower(email) = 'haider.a.h.g.1@gmail.com';

-- ملحوظة: أضف دعوات المعلمين في database/teacher-accounts.sql بعد تعديل العناوين والجنس والمادة.
