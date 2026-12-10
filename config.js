/* إعدادات منصة تعليم.
   Supabase URL يمكن تغييره حسب مشروعك. المفتاح هنا Publishable/anon فقط، وليس service_role.
*/
window.TA3LEEM_CONFIG = {
  supabaseUrl: 'https://okarfvmvlnvepychdbgv.supabase.co',
  supabaseAnonKey: 'PASTE_YOUR_SUPABASE_PUBLISHABLE_KEY_HERE',
  developerEmail: 'haider.a.h.g.1@gmail.com',
  appName: 'تَعْليم',
  gradeLabel: 'الصف الثاني الإعدادي · 2026/2027',
  dailyGoal: 10,
  subjects: [
    { id: 'arabic', name: 'اللغة العربية', short: 'عربي', icon: '✍️', color: '#286C59', art: 'arabic-cover.svg', gallery: ['arabic-scene-01.webp'], tint: '#E5F2E9' },
    { id: 'science', name: 'العلوم', short: 'علوم', icon: '⚗️', color: '#247E83', art: 'science-cover.svg', gallery: ['science-scene-01.webp','science-scene-02.webp'], tint: '#E2F3F1' },
    { id: 'english', name: 'اللغة الإنجليزية', short: 'English', icon: '🔤', color: '#5366A5', art: 'english-cover.svg', gallery: ['english-scene-01.webp'], tint: '#E9ECF8' },
    { id: 'math', name: 'الرياضيات', short: 'رياضيات', icon: '∑', color: '#B56C38', art: 'math-cover.svg', gallery: ['math-scene-01.webp'], tint: '#F8EBDD' },
    { id: 'social', name: 'الدراسات الاجتماعية', short: 'دراسات', icon: '🌍', color: '#A45F43', art: 'social-cover.svg', gallery: ['social-scene-01.webp'], tint: '#F7EAE4' },
    { id: 'ict', name: 'تكنولوجيا المعلومات', short: 'تكنولوجيا', icon: '⌘', color: '#4D6D9B', art: 'ict-cover.svg', gallery: [], tint: '#E7EDF8' },
    { id: 'religion', name: 'التربية الدينية الإسلامية', short: 'دين', icon: '☾', color: '#527A55', art: 'religion-cover.svg', gallery: ['religion-scene-01.webp'], tint: '#E9F1E5' }
  ]
};
