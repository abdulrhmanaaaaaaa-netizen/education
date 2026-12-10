# تَعْليم — نسخة الملفات المبسطة للرفع إلى GitHub وCloudflare Pages

هذه النسخة مرتبة لتسهيل رفعها من الهاتف: كل الصور والرسومات ملفات مباشرة في الجذر بجوار index.html، والأسئلة في مجلد واحد، وملفات SQL والمصادر في الجذر. لا توجد مجلدات صور متداخلة.

## شكل المشروع

جميع الصور موجودة مباشرة في الجذر بأسماء واضحة وفريدة مثل `arabic-cover.svg` و`arabic-lesson-01.svg` و`science-scene-01.webp`؛ لا يوجد مجلد `assets` أو مجلد صور داخلي.

```text
(index.html وبقية ملفات الموقع في الجذر)
├── index.html
├── app.js
├── style.css
├── config.js
├── catalog.js
├── _routes.json
├── schema.sql                 # شغّله في Supabase SQL Editor
├── teacher-accounts.sql       # قالب دعوات المعلمين
├── arabic-bank.pdf / .docx    # ملفات المصادر، مباشرة في الجذر
├── science-bank.pdf / .docx
├── english-bank.pdf / .docx
├── math-bank.pdf / .docx
├── social-bank.pdf / .docx
├── ict-bank.pdf / .docx
├── religion-bank.pdf / .docx
├── (كل الصور والرسومات SVG/WEBP مباشرة في الجذر بجوار index.html)
├── questions/                 # ملف JSON واحد لكل مادة مباشرة هنا
└── functions/api/ai.js        # المسار المتداخل الضروري لتشغيل API على Cloudflare
```

## رفع الملفات

1. فك ضغط ZIP على هاتفك.
2. افتح مستودع GitHub الخاص بالموقع.
3. ارفع محتويات المجلد `ta3leem-simple-root` نفسها، لا ترفع المجلد الخارجي كطبقة إضافية.
4. يجب أن يظهر `index.html` و`app.js` و`config.js` في الصفحة الرئيسية للمستودع.
5. اترك `functions/api/ai.js` في هذا المسار بالضبط؛ Cloudflare Pages يحتاج هذا الترتيب لتشغيل `/api/ai`.
6. اترك مجلد `questions` كما هو. الصور كلها موجودة مباشرة في جذر المستودع بجوار index.html.
7. بعد Commit changes انتظر نجاح نشر Cloudflare Pages.

## إعداد Supabase

1. افتح `schema.sql` وانسخ محتواه إلى Supabase → SQL Editor → New query ثم Run.
2. افتح `config.js` وضع رابط مشروعك وPublishable Key في `supabaseUrl` و`supabaseAnonKey`.
3. لا تضع `service_role` في ملفات الواجهة.
4. اضبط Authentication → URL Configuration وGoogle Provider حسب نطاق موقعك.

## دعوة المعلمين

افتح `teacher-accounts.sql`، وعدّل قالب الدعوة بإيميل المعلم والاسم والجنس والمادة، ثم شغّل الاستعلام في SQL Editor قبل إنشاء المعلم لحسابه.

## الذكاء الاصطناعي

الوظيفة موجودة في `functions/api/ai.js` وتُخدم على `/api/ai`. مفتاح Nox موجود في ملف الخادم. اختبر الخدمة بعد النشر عبر:

`https://YOUR-DOMAIN/api/ai?task=health`

نجاح health يفحص تشغيل الوظيفة ووجود المفتاح فقط، ولا يثبت بمفرده أن المزود الخارجي قبل المفتاح.

## ملاحظة حول سهولة الرفع

تم نقل كل الصور الـ196 من `assets/subjects/...` إلى جذر المستودع مباشرة، مع أسماء فريدة توضح المادة ونوع الصورة. وتم نقل ملفات PDF وDOCX وSQL إلى الجذر. لم يتم تسطيح `functions/api` لأن تغيير مساره سيعطّل توجيه Cloudflare Pages Functions.
