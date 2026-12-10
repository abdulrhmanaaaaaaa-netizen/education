-- قالب دعوة المعلمين: عدّل كل بريد واسم وجنس ومادة قبل التشغيل.
-- يجب إضافة الدعوات قبل أن ينشئ المعلم حسابه.
-- الجنس: male أو female. المادة: arabic / science / english / math / social / ict / religion.

-- insert into public.teacher_invites (email, display_name, gender, subject_id, active)
-- values
--   ('teacher1@example.com', 'أ. أحمد', 'male', 'arabic', true),
--   ('teacher2@example.com', 'أ. منى', 'female', 'science', true)
-- on conflict (email) do update set
--   display_name = excluded.display_name,
--   gender = excluded.gender,
--   subject_id = excluded.subject_id,
--   active = excluded.active;

-- إذا كان المعلم أنشأ حسابه قبل إضافة الدعوة، نفّذ التحديث اليدوي بعد إدخال الدعوة:
-- update public.profiles
-- set role = 'teacher', gender = 'male', subject_id = 'arabic'
-- where lower(email) = lower('teacher1@example.com');
