'use strict';

/* تعليم — تطبيق عربي Vanilla JS + Supabase REST + Cloudflare Pages Functions. */
const CONFIG = window.TA3LEEM_CONFIG || {};
const SUPABASE_URL = String(CONFIG.supabaseUrl || '').replace(/\/$/, '');
const SUPABASE_KEY = String(CONFIG.supabaseAnonKey || '');
const SUBJECTS = Array.isArray(CONFIG.subjects) ? CONFIG.subjects : [];
const CATALOG = window.TA3LEEM_CATALOG || {};
const AUTH_KEY = 'ta3leem_auth_v2';
const THEME_KEY = 'ta3leem_theme_v3';
const app = document.getElementById('app');
const $ = (s, root=document) => root.querySelector(s);
const $$ = (s, root=document) => [...root.querySelectorAll(s)];
const esc = (v='') => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => { if (crypto.randomUUID) return crypto.randomUUID(); const b = crypto.getRandomValues(new Uint8Array(16)); b[6]=(b[6]&15)|64; b[8]=(b[8]&63)|128; const h=[...b].map(x=>x.toString(16).padStart(2,'0')).join(''); return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`; };
const nowText = value => new Date(value || Date.now()).toLocaleTimeString('ar-EG',{hour:'2-digit',minute:'2-digit'});
const subjectById = id => SUBJECTS.find(s => s.id === id) || SUBJECTS[0];
const lessonList = id => Array.isArray(CATALOG[id]) ? CATALOG[id] : [];
const typeNames = {mcq:'اختيار من متعدد',tf:'صح أو خطأ',fill:'أكمل',short:'إجابة كتابية',why:'علّل',explain:'فسّر',compare:'قارن',what:'ماذا يحدث؟',apply:'مسألة / تطبيق',essay:'سؤال مقالي'};
const state = {
  page:'home', authMode:'login', session:null, authUser:null, profile:null, theme:readTheme(),
  bank:[], baseBank:[], loadedSubjects:new Set(), questionCounts:{}, questionOverrides:[], activeSubject:'arabic', activeLesson:'all', kindFilter:'all', bankSearch:'',
  quiz:null, lastResult:null, aiThreadId:null, aiMessages:[], aiReady:false, aiBusy:false, aiFile:null,
  contacts:[], counterpart:null, teacherMessages:[], teacherQuestionSearch:'', teacherQuestionSubject:'arabic', editingQuestion:null,
  mascotIndex:0, sidebarOpen:false, profileLoading:false
};

function readTheme(){ try{return localStorage.getItem(THEME_KEY)==='dark'?'dark':'light';}catch{return 'light';} }
function toast(message){const el=$('#toast');if(!el)return;el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2900);}
function roleName(role){return ({student:'طالب',teacher:'معلم',developer:'مطوّر'}[role]||'عضو');}
function rankOf(points){const p=Number(points)||0;return p>=500?'قائد المعرفة':p>=250?'متقدّم':p>=100?'متمكّن':p>=30?'مجتهد':'بداية جميلة';}
function pointsLabel(){return state.profile?.role==='developer'?'∞':Number(state.profile?.points||0).toLocaleString('ar-EG');}
function shuffle(items){const copy=[...items];for(let i=copy.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]];}return copy;}
function currentId(){return state.authUser?.id || null;}
function authHeaders(extra={}){return {apikey:SUPABASE_KEY,Authorization:`Bearer ${state.session?.access_token||SUPABASE_KEY}`,...extra};}
function requireConfig(){return Boolean(SUPABASE_URL && SUPABASE_KEY && !SUPABASE_KEY.includes('PASTE_YOUR'))}

async function loadQuestionBanks(){
  const response=await fetch('questions/index.json',{cache:'force-cache'});
  if(!response.ok)throw new Error(`تعذر تحميل فهرس بنك الأسئلة (${response.status})`);
  const index=await response.json();
  state.questionCounts=index.subjects||{};
  state.totalQuestions=Number(index.total)||Object.values(state.questionCounts).reduce((a,b)=>a+Number(b||0),0);
}
async function loadSubjectBank(subjectId){
  if(state.loadedSubjects.has(subjectId))return;
  const response=await fetch(`questions/${encodeURIComponent(subjectId)}.json`,{cache:'force-cache'});
  if(!response.ok)throw new Error(`تعذر تحميل بنك ${subjectById(subjectId)?.name||subjectId} (${response.status})`);
  const data=await response.json();
  if(!Array.isArray(data))throw new Error(`ملف أسئلة ${subjectId} ليس قائمة أسئلة.`);
  state.baseBank.push(...data);
  state.loadedSubjects.add(subjectId);
  rebuildLoadedBank();
}
function rebuildLoadedBank(){
  const byId=new Map(state.baseBank.map(q=>[q.id,q]));
  for(const row of state.questionOverrides){
    if(!state.loadedSubjects.has(row.subject_id))continue;
    const payload=cleanQuestion(row.payload||{});
    if(!payload.id)payload.id=row.question_key;
    if(byId.has(row.question_key))byId.set(row.question_key,{...byId.get(row.question_key),...payload});
    else if(row.is_active!==false)byId.set(row.question_key,payload);
  }
  state.bank=[...byId.values()];
}


async function authRequest(path, body, method='POST'){
  const response = await fetch(`${SUPABASE_URL}${path}`,{
    method,headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  const text = await response.text();
  let data={};try{data=text?JSON.parse(text):{};}catch{data={message:text};}
  if(!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || `خطأ المصادقة (${response.status})`);
  return data;
}
function storeSession(session){
  state.session=session;
  try{if(session)localStorage.setItem(AUTH_KEY,JSON.stringify(session));else localStorage.removeItem(AUTH_KEY);}catch{}
}
async function refreshSession(){
  const refreshToken=state.session?.refresh_token;
  if(!refreshToken) return false;
  try{
    const data=await authRequest('/auth/v1/token?grant_type=refresh_token',{refresh_token:refreshToken});
    storeSession(data);state.authUser=data.user||null;return true;
  }catch{storeSession(null);state.authUser=null;state.profile=null;return false;}
}
async function getAuthUser(){
  if(!state.session?.access_token) return null;
  let response=await fetch(`${SUPABASE_URL}/auth/v1/user`,{headers:authHeaders()});
  if(response.status===401 && await refreshSession()) response=await fetch(`${SUPABASE_URL}/auth/v1/user`,{headers:authHeaders()});
  if(!response.ok){storeSession(null);return null;}
  state.authUser=await response.json();return state.authUser;
}
async function signUp({email,password,name,gender,classroom}){
  const data=await authRequest('/auth/v1/signup',{
    email,password,
    data:{full_name:name,gender,classroom,app:'ta3leem'}
  });
  if(data.access_token) storeSession(data);
  return data;
}
async function signIn(email,password){
  const data=await authRequest('/auth/v1/token?grant_type=password',{email,password});
  storeSession(data);state.authUser=data.user||null;return data;
}
async function signOut(){
  try{if(state.session?.access_token)await fetch(`${SUPABASE_URL}/auth/v1/logout`,{method:'POST',headers:authHeaders()});}catch{}
  storeSession(null);state.authUser=null;state.profile=null;state.aiThreadId=null;state.aiMessages=[];state.contacts=[];state.counterpart=null;state.page='home';render();
}
async function handleOAuthCallback(){
  const url=new URL(location.href);const code=url.searchParams.get('code');
  if(!code)return false;
  const verifier=sessionStorage.getItem('ta3leem_pkce_verifier');
  if(!verifier)throw new Error('وصل رد Google دون رمز PKCE. ابدأ تسجيل الدخول من جديد.');
  const data=await authRequest('/auth/v1/token?grant_type=pkce',{auth_code:code,code_verifier:verifier});
  sessionStorage.removeItem('ta3leem_pkce_verifier');storeSession(data);
  url.searchParams.delete('code');url.searchParams.delete('state');history.replaceState({},'',url.pathname+url.search+url.hash);
  return true;
}
function randomVerifier(){const bytes=crypto.getRandomValues(new Uint8Array(48));return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');}
function base64Url(bytes){return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
async function signInGoogle(){
  if(!requireConfig())throw new Error('أضف Supabase URL وPublishable Key في config.js أولًا.');
  const verifier=randomVerifier();sessionStorage.setItem('ta3leem_pkce_verifier',verifier);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
  const challenge=base64Url(digest);
  const redirect=location.origin+location.pathname;
  const url=new URL(`${SUPABASE_URL}/auth/v1/authorize`);
  url.searchParams.set('provider','google');url.searchParams.set('redirect_to',redirect);
  url.searchParams.set('code_challenge',challenge);url.searchParams.set('code_challenge_method','s256');
  location.assign(url.toString());
}

async function db(table,query='',options={}){
  const method=options.method||'GET';
  const headers=authHeaders({'Content-Type':'application/json'});
  if(options.prefer)headers.Prefer=options.prefer;
  const url=`${SUPABASE_URL}/rest/v1/${table}${query?`?${query}`:''}`;
  const response=await fetch(url,{method,headers,...(options.body===undefined?{}:{body:JSON.stringify(options.body)})});
  const text=await response.text();let data=null;try{data=text?JSON.parse(text):null;}catch{data=text;}
  if(!response.ok)throw new Error(data?.message||data?.details||data?.hint||`تعذر تنفيذ العملية في ${table} (${response.status})`);
  return data;
}
async function rpc(name,body={}){
  const response=await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`,{method:'POST',headers:authHeaders({'Content-Type':'application/json'}),body:JSON.stringify(body)});
  const text=await response.text();let data=null;try{data=text?JSON.parse(text):null;}catch{data=text;}
  if(!response.ok)throw new Error(data?.message||data?.details||`تعذر تشغيل ${name} (${response.status})`);
  return data;
}
async function loadProfile(){
  const id=currentId();if(!id)throw new Error('لا توجد جلسة دخول.');
  let rows=await db('profiles',`select=id,full_name,gender,role,classroom,subject_id,avatar,bio,points,xp,streak,created_at&id=eq.${encodeURIComponent(id)}`);
  if(!rows?.length){await new Promise(r=>setTimeout(r,350));rows=await db('profiles',`select=id,full_name,gender,role,classroom,subject_id,avatar,bio,points,xp,streak,created_at&id=eq.${encodeURIComponent(id)}`);}
  if(!rows?.length)throw new Error('لم يتم إنشاء ملف الحساب في قاعدة البيانات. تأكد من تشغيل database/schema.sql.');
  state.profile={...rows[0],email:state.authUser?.email||''};state.activeSubject=state.profile.subject_id||'arabic';
  return state.profile;
}
async function boot(){
  document.body.classList.toggle('dark',state.theme==='dark');
  try{
    await loadQuestionBanks();
    if(!requireConfig()){renderLogin('أضف مفتاح Supabase العام في config.js ثم حدّث الصفحة.');return;}
    await handleOAuthCallback();
    try{const raw=localStorage.getItem(AUTH_KEY);if(raw)state.session=JSON.parse(raw);}catch{}
    if(state.session?.access_token){
      const authUser=await getAuthUser();
      if(authUser){await loadProfile();if(!state.profile.gender){state.page='gender-setup';renderGenderSetup();return;}await loadQuestionOverrides();render();return;}
    }
    renderLogin();
  }catch(error){console.error(error);renderLogin(error.message||'تعذر بدء المنصة.');}
}

function renderLogin(message=''){
  const registering=state.authMode==='register';
  app.innerHTML=`<main class="auth-page"><section class="auth-grid">
    <aside class="auth-visual"><div class="brand"><div class="brand-logo">ت</div><span><strong>تَعْليم</strong><small>مساحة تتقدم فيها كل يوم</small></span></div>
      <div class="auth-copy"><span class="eyebrow">✦ ${esc(CONFIG.gradeLabel||'رحلتك التعليمية')}</span><h2>كل سؤال يفتح<br><em>طريقًا جديدًا.</em></h2><p>تدرّب على منهجك، افهم أخطاءك مع الذكاء الاصطناعي، واطلب مساعدة معلمك في بيئة دراسية منظمة.</p></div>
      <img class="auth-owl" src="mascot-owl.webp" alt="سراج، رفيقك الدراسي"/><div class="auth-visual-foot"><span><b>01</b> تدريب ذكي</span><span><b>02</b> متابعة حقيقية</span><span><b>03</b> معلمون</span></div>
    </aside>
    <section class="auth-form-panel"><span class="eyebrow">${registering?'انضم إلى مساحة تعليم':'أهلًا بعودتك'}</span><h1>${registering?'أنشئ حسابك':'تسجيل الدخول'}</h1><p>${registering?'استخدم بريدك الإلكتروني لإنشاء حسابك وحفظ مستواك على كل أجهزتك.':'سجّل الدخول لمتابعة دروسك ونقاطك ومحادثاتك.'}</p>
      ${!requireConfig()?'<div class="setup-note">لم يتم إدخال Supabase Publishable Key في config.js بعد. أضفه قبل استخدام التسجيل الحقيقي.</div>':''}
      <form id="authForm" novalidate>
        ${registering?`<div class="form-field"><label for="authName">الاسم الذي سيظهر للطلاب</label><input id="authName" maxlength="60" required autocomplete="name" placeholder="اسمك الكامل"></div>
          <div class="form-field"><label>الجنس — لضبط مجموعات التواصل الآمنة</label><div class="gender-options"><label class="gender-option"><input type="radio" name="gender" value="male" required><span>👦 ذكر</span></label><label class="gender-option"><input type="radio" name="gender" value="female" required><span>👧 أنثى</span></label></div></div>
          <div class="form-field"><label for="authClass">الصف والفصل</label><input id="authClass" maxlength="50" required placeholder="مثال: الثاني الإعدادي / 2-1"></div>`:''}
        <div class="form-field"><label for="authEmail">البريد الإلكتروني</label><input id="authEmail" type="email" required autocomplete="email" placeholder="name@example.com" dir="ltr"></div>
        <div class="form-field"><label for="authPassword">كلمة المرور</label><input id="authPassword" type="password" minlength="8" required autocomplete="${registering?'new-password':'current-password'}" placeholder="8 أحرف على الأقل" dir="ltr"></div>
        <div id="authError" class="auth-error" role="alert">${esc(message)}</div>
        <button class="primary-btn wide" type="submit" ${!requireConfig()?'disabled':''}>${registering?'إنشاء الحساب':'دخول إلى المنصة'} ←</button>
      </form>
      <div class="auth-separator">أو</div>
      <button class="google-btn" id="googleLogin" type="button" ${!requireConfig()?'disabled':''}><svg class="google-mark" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.7 7.18l7.58 5.88c4.42-4.08 7.16-10.08 7.16-17.53z"/><path fill="#FBBC05" d="M10.53 28.59A14.4 14.4 0 0 1 9.75 24c0-1.59.27-3.12.75-4.59l-7.98-6.19A23.9 23.9 0 0 0 0 24c0 3.87.93 7.53 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.92l-7.58-5.88c-2.1 1.41-4.79 2.25-8.32 2.25-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>المتابعة باستخدام Google</button>
      <div class="auth-switch">${registering?'لديك حساب بالفعل؟':'ليس لديك حساب؟'} <button id="switchAuth" type="button">${registering?'تسجيل الدخول':'إنشاء حساب جديد'}</button></div>
    </section></section></main>`;
  $('#switchAuth').onclick=()=>{state.authMode=registering?'login':'register';renderLogin();};
  $('#googleLogin').onclick=async()=>{try{await signInGoogle();}catch(e){$('#authError').textContent=e.message;}};
  $('#authForm').onsubmit=handleAuth;
}
async function handleAuth(event){
  event.preventDefault();const button=$('button[type="submit"]',event.currentTarget);button.disabled=true;
  const error=$('#authError');if(error)error.textContent='';
  try{
    const email=$('#authEmail').value.trim().toLowerCase();const password=$('#authPassword').value;
    if(!email||!email.includes('@'))throw new Error('اكتب بريدًا إلكترونيًا صحيحًا.');
    if(password.length<8)throw new Error('اجعل كلمة المرور 8 أحرف على الأقل.');
    if(state.authMode==='register'){
      const name=$('#authName').value.trim();const gender=$('input[name="gender"]:checked')?.value;const classroom=$('#authClass').value.trim();
      if(name.length<2||!gender||!classroom)throw new Error('أكمل الاسم والجنس والصف والفصل.');
      const data=await signUp({email,password,name,gender,classroom});
      if(!data.access_token){toast('أرسلنا رسالة تأكيد إلى بريدك. أكّد البريد ثم سجّل الدخول.');state.authMode='login';renderLogin('راجع بريدك لتأكيد الحساب أولًا.');return;}
      state.authUser=data.user||null;await finishLogin();toast('تم إنشاء حسابك.');
    }else{
      await signIn(email,password);await finishLogin();toast('تم تسجيل الدخول.');
    }
  }catch(e){if(error)error.textContent=e.message||'تعذر إتمام العملية.';}
  finally{button.disabled=false;}
}
async function finishLogin(){
  if(!state.authUser)await getAuthUser();if(!state.authUser)throw new Error('تعذر قراءة الحساب بعد تسجيل الدخول.');
  await loadProfile();state.page='home';await loadQuestionOverrides();render();
}

function renderGenderSetup(){
  app.innerHTML=`<main class="auth-page"><section class="auth-grid"><aside class="auth-visual"><div class="brand"><div class="brand-logo">ت</div><span><strong>تَعْليم</strong><small>خطوة أخيرة لإعداد حسابك</small></span></div><div class="auth-copy"><span class="eyebrow">خصوصية التواصل</span><h2>نرتّب مساحة<br><em>آمنة للجميع.</em></h2><p>نستخدم اختيارك لتحديد مجموعة المعلمين المتاحين للمراسلة. لا يمكن تغييره من الملف الشخصي بعد الحفظ.</p></div><img class="auth-owl" src="mascot-owl.webp" alt="سراج"><div class="auth-visual-foot"><span>خصوصية افتراضية</span><span>مراسلات تعليمية فقط</span></div></aside><section class="auth-form-panel"><span class="eyebrow">إكمال الملف الشخصي</span><h1>اختر مجموعتك</h1><p>لم تُسجّل هذه المعلومة في حسابك بعد. اخترها مرة واحدة لإظهار المعلمين المناسبين لك.</p><form id="genderSetupForm"><div class="form-field"><label>الجنس</label><div class="gender-options"><label class="gender-option"><input type="radio" name="gender" value="male" required><span>👦 ذكر</span></label><label class="gender-option"><input type="radio" name="gender" value="female" required><span>👧 أنثى</span></label></div></div><div id="genderSetupError" class="auth-error"></div><button class="primary-btn wide" type="submit">حفظ ومتابعة ←</button></form></section></section></main>`;
  $('#genderSetupForm').onsubmit=async e=>{e.preventDefault();const gender=$('input[name="gender"]:checked')?.value;if(!gender)return;const button=$('button[type="submit"]',e.currentTarget);button.disabled=true;try{await rpc('set_my_gender',{p_gender:gender});await loadProfile();await loadQuestionOverrides();state.page='home';render();toast('تم إعداد حسابك.');}catch(error){$('#genderSetupError').textContent=error.message;}finally{button.disabled=false;}};
}

async function loadQuestionOverrides(){
  try{
    const rows=await db('teacher_questions','select=question_key,subject_id,lesson_id,payload,is_active&is_active=eq.true&limit=3000');
    state.questionOverrides=Array.isArray(rows)?rows:[];
    rebuildLoadedBank();
  }catch(error){console.warn('لم يتم تحميل إضافات المعلمين:',error.message);state.questionOverrides=[];rebuildLoadedBank();}
}

function cleanQuestion(q){return {id:String(q.id||''),subject:String(q.subject||q.subject_id||''),lesson:String(q.lesson||q.lesson_id||''),unit:String(q.unit||''),q:String(q.q||''),type:['mcq','tf','fill','short','why','explain','compare','what','apply','essay'].includes(q.type)?q.type:'short',opts:Array.isArray(q.opts)?q.opts.slice(0,6).map(String):[],a:q.a??'',why:String(q.why||''),keywords:Array.isArray(q.keywords)?q.keywords:[],diff:q.diff||'medium',typeLabel:q.typeLabel||typeNames[q.type]||'سؤال كتابي',lessonTitle:q.lessonTitle||'',unitTitle:q.unitTitle||''};}

function mascotCard(compact=false){
  return `<div class="hero-mascot ${compact?'compact':''}"><div class="mascot-tip" id="mascotTip">${['أنا سراج! أقدر أساعدك تبدأ بخطوة صغيرة.','اسأل بوضوح، وسنحل الفكرة معًا.','الخطأ ليس نهاية الطريق؛ هو معلومة جديدة.'][state.mascotIndex%3]}</div><img src="mascot-owl.webp" alt="سراج، رفيقك الدراسي" data-action="mascot-talk" role="button" tabindex="0" title="اضغط على سراج للتحدث"/></div>`;
}
function navItems(){
  const role=state.profile?.role||'student';
  const base=[['home','⌂','الرئيسية'],['subjects','▤','المواد والأسئلة'],['ai','✦','مساعد سراج'],['messages','✉','مراسلة المعلم'],['leaderboard','♛','لوحة المتصدرين'],['profile','○','ملفي الشخصي']];
  if(role==='teacher'||role==='developer'){base.splice(3,0,['teacher-questions','✎','إدارة الأسئلة']);if(role==='developer')base.splice(4,0,['admin','⚙','إدارة المنصة']);}
  return base;
}
function shell(content,title='تَعْليم'){
  const p=state.profile||{};const nav=navItems();
  const navHtml=nav.map(([id,icon,label])=>`<button class="nav-item ${state.page===id?'active':''}" data-page="${id}"><span class="nav-icon">${icon}</span><span>${label}</span></button>`).join('');
  app.innerHTML=`<div class="mobile-overlay ${state.sidebarOpen?'show':''}" data-action="close-menu"></div><div class="app-shell">
    <aside class="sidebar ${state.sidebarOpen?'open':''}"><div class="brand"><div class="brand-logo">ت</div><span><strong>تَعْليم</strong><small>${esc(CONFIG.gradeLabel||'منصة التعلّم الذكي')}</small></span></div>
      <div class="profile-mini"><div class="avatar">${esc(Array.from(p.full_name||'ط')[0]||'ط')}</div><div><strong>${esc(p.full_name||p.email||'مستخدم')}</strong><small>${roleName(p.role)} · ${esc(p.classroom||p.subject_id||'')}</small></div></div>
      <div class="mini-points"><span><b>${pointsLabel()}</b>نقطة</span><span><b>${Number(p.xp||0).toLocaleString('ar-EG')}</b>XP</span></div>
      <div class="nav-label">مساحتك</div><nav class="nav-list">${navHtml}</nav>
      <div class="sidebar-bottom"><button class="nav-item" data-action="theme"><span class="nav-icon">${state.theme==='dark'?'☀':'☾'}</span><span>تغيير المظهر</span></button><button class="nav-item" data-action="logout"><span class="nav-icon">↪</span><span>تسجيل الخروج</span></button></div>
    </aside>
    <div class="main-area"><header class="topbar"><button class="menu-toggle" data-action="toggle-menu" aria-label="القائمة">☰</button><div class="topbar-title">${esc(title)}</div><div class="topbar-actions"><button data-page="ai">✦ اسأل سراج</button><button data-action="theme">${state.theme==='dark'?'☀':'☾'}</button></div></header><main class="page-container">${content}</main></div>
    <nav class="mobile-nav"><button class="${state.page==='home'?'active':''}" data-page="home"><span>⌂</span>الرئيسية</button><button class="${state.page==='subjects'?'active':''}" data-page="subjects"><span>▤</span>المواد</button><button class="${state.page==='ai'?'active':''}" data-page="ai"><span>✦</span>سراج</button><button class="${state.page==='messages'?'active':''}" data-page="messages"><span>✉</span>المعلم</button><button class="${state.page==='profile'?'active':''}" data-page="profile"><span>○</span>حسابي</button></nav>
  </div>`;
}
function greeting(){const h=new Date().getHours();return h<12?'صباح الخير':h<17?'يومك جميل':'مساء الخير';}
function renderHome(){
  const p=state.profile||{};
  if(p.role==='teacher'||p.role==='developer'){
    shell(`<section class="dashboard-hero"><div><span class="hero-kicker"><i></i>مساحة الكادر التعليمي</span><h1>مرحبًا ${esc(p.full_name||'بك')}<br>أثرُك يصنع فرقًا.</h1><p>أدر الأسئلة، راجع رسائل الطلاب من مجموعتك، وساعدهم على التقدم بخطوات واضحة.</p><div class="hero-actions"><button class="primary-btn" data-page="teacher-questions">إدارة بنك الأسئلة ←</button><button class="ghost-btn" data-page="messages">رسائل الطلاب</button></div></div>${mascotCard()}</section><div class="stat-strip"><div class="stat-tile"><span class="stat-icon">📚</span><strong>${state.bank.length.toLocaleString('ar-EG')}</strong><small>سؤال في المكتبة</small></div><div class="stat-tile"><span class="stat-icon">🧑‍🏫</span><strong>${roleName(p.role)}</strong><small>نوع الحساب</small></div><div class="stat-tile"><span class="stat-icon">✦</span><strong>${pointsLabel()}</strong><small>النقاط</small></div><div class="stat-tile"><span class="stat-icon">✉</span><strong>آمن</strong><small>تواصل حسب المجموعة</small></div></div><div class="dashboard-grid"><section class="card section-card"><div class="section-title"><div><h2>أدواتك الأساسية</h2><p>إدارة المحتوى والتواصل مع الطلاب.</p></div></div><div class="quick-grid"><button class="quick-card" data-page="teacher-questions"><span>✎</span><b>إضافة وتعديل الأسئلة</b><small>تظهر التغييرات للطلاب مباشرة</small></button><button class="quick-card" data-page="messages"><span>✉</span><b>رسائل الطلاب</b><small>رد على الاستفسارات التعليمية</small></button><button class="quick-card" data-page="ai"><span>✦</span><b>مساعد سراج</b><small>جرّب الشرح والتقييم</small></button>${p.role==='developer'?'<button class="quick-card" data-page="admin"><span>⚙</span><b>إدارة المنصة</b><small>حسابات المعلمين والإعدادات</small></button>':''}</div></section><section class="card section-card"><div class="section-title"><div><h2>مبدأ المنصة</h2><p>الخصوصية أولًا</p></div></div><p class="muted small" style="line-height:2.2">مراسلات الطلاب تقتصر على المعلمين من المجموعة نفسها. يستطيع المعلم تحرير أسئلة أي مادة، وتحفظ التعديلات في قاعدة البيانات بدل الحاجة إلى تعديل ملفات الموقع.</p></section></div>`,p.role==='developer'?'إدارة المنصة':'لوحة المعلم');
    return;
  }
  const qcount=Number(state.totalQuestions||state.bank.length);const subjects=SUBJECTS.map(s=>`<button class="subject-card" style="--subject-color:${s.color};--subject-tint:${s.tint}" data-action="select-subject" data-subject="${s.id}"><span class="subject-icon">${s.icon}</span><strong>${esc(s.name)}</strong><small>${Number(state.questionCounts[s.id]||state.bank.filter(q=>q.subject===s.id).length).toLocaleString('ar-EG')} سؤال وتدريب</small></button>`).join('');
  shell(`<section class="dashboard-hero"><div><span class="hero-kicker"><i></i>${esc(CONFIG.gradeLabel||'رحلتك الدراسية')}</span><h1>${greeting()}، ${esc((p.full_name||'يا بطل').split(' ')[0])} 👋<br>جاهز تضيف إنجازًا جديدًا؟</h1><p>اختَر مادة، حلّ سؤالًا، أو افتح مساعد سراج ليفسر لك الفكرة. تقدمك محفوظ على حسابك.</p><div class="hero-actions"><button class="primary-btn" data-page="subjects">ابدأ التدريب ←</button><button class="ghost-btn" data-page="ai">تحدث مع سراج</button></div></div>${mascotCard()}</section>
    <div class="stat-strip"><div class="stat-tile"><span class="stat-icon">✦</span><strong>${pointsLabel()}</strong><small>إجمالي النقاط</small></div><div class="stat-tile"><span class="stat-icon">⚡</span><strong>${Number(p.xp||0).toLocaleString('ar-EG')}</strong><small>خبرة XP</small></div><div class="stat-tile"><span class="stat-icon">✓</span><strong>${Number(p.streak||0).toLocaleString('ar-EG')}</strong><small>أيام الاستمرار</small></div><div class="stat-tile"><span class="stat-icon">📚</span><strong>${qcount.toLocaleString('ar-EG')}</strong><small>سؤال في المكتبة</small></div></div>
    <div class="dashboard-grid"><section class="card section-card"><div class="section-title"><div><h2>اختر مادة اليوم</h2><p>كل مادة لها بنك أسئلة مسطح وسهل الوصول.</p></div><button class="text-link" data-page="subjects">كل المواد ←</button></div><div class="subject-grid">${subjects}</div></section><section class="card section-card"><div class="section-title"><div><h2>مسارات سريعة</h2><p>ابدأ من هنا دون خطوات كثيرة.</p></div></div><div class="quick-grid"><button class="quick-card" data-page="subjects"><span>✍️</span><b>بنك الأسئلة</b><small>أكمل وعلل وفسّر</small></button><button class="quick-card" data-page="ai"><span>✦</span><b>مساعد سراج</b><small>اسأل واشرح فكرتك</small></button><button class="quick-card" data-page="messages"><span>✉</span><b>اسأل معلمك</b><small>مراسلة آمنة حسب المجموعة</small></button><button class="quick-card" data-page="leaderboard"><span>♛</span><b>التصنيف</b><small>تابع تقدمك بين زملائك</small></button></div></section></div>`, 'الرئيسية');
}
function renderSubjects(){
  const cards=SUBJECTS.map(s=>`<button class="subject-feature" style="--subject-color:${s.color};--subject-tint:${s.tint}" data-action="select-subject" data-subject="${s.id}"><div class="subject-feature-head"><span class="subject-feature-icon">${s.icon}</span><span class="pill">${lessonList(s.id).length} درس</span></div><h3>${esc(s.name)}</h3><p>${Number(state.questionCounts[s.id]||state.bank.filter(q=>q.subject===s.id).length).toLocaleString('ar-EG')} سؤال · تدريب وتقييم ذكي</p><img src="${esc(s.art)}" alt="" loading="lazy"></button>`).join('');
  shell(`<div class="page-heading"><div><span class="eyebrow">مكتبة التعلّم</span><h1>المواد الدراسية</h1><p>اختر مادة لاستعراض الدروس وأنواع الأسئلة والتدريب بالذكاء الاصطناعي.</p></div></div><div class="subjects-grid">${cards}</div>`,'المواد');
}
function renderSubject(){
  const s=subjectById(state.activeSubject);const lessons=lessonList(s.id);const list=lessons.map(l=>{
    const count=state.bank.filter(q=>q.subject===s.id&&q.lesson===l.id).length;
    return `<article class="lesson-row"><img class="lesson-thumb" src="${esc(l.image||s.art)}" alt="" loading="lazy"><div class="lesson-row-main"><strong>${esc(l.title)}</strong><small>${esc(l.unit||l.category||'')} · ${count} سؤال</small></div><button class="ghost-btn" data-action="open-lesson" data-lesson="${esc(l.id)}">افتح الدرس</button></article>`;
  }).join('');
  shell(`<div class="page-heading"><div><span class="eyebrow">${s.icon} مادة دراسية</span><h1>${esc(s.name)}</h1><p>${lessons.length} درسًا — ${Number(state.questionCounts[s.id]||state.bank.filter(q=>q.subject===s.id).length).toLocaleString('ar-EG')} سؤال وتدريب.</p></div><button class="primary-btn" data-action="start-practice" data-lesson="all">اختبار شامل</button></div><div class="bank-toolbar"><input id="lessonSearch" placeholder="ابحث عن درس..." aria-label="بحث في الدروس"><select id="lessonMode"><option value="all">كل الدروس</option><option value="revision">الدروس التي لها مراجعة</option></select></div><div class="lesson-list" id="lessonList">${list}</div><div style="margin-top:15px;display:flex;gap:8px;flex-wrap:wrap"><button class="secondary-btn" data-action="open-bank" data-kind="all">كل أسئلة المادة</button><button class="ghost-btn" data-action="open-bank" data-kind="fill">أكمل</button><button class="ghost-btn" data-action="open-bank" data-kind="short">علل وأسئلة كتابية</button></div>`,s.name);
  $('#lessonSearch')?.addEventListener('input',e=>$$('.lesson-row',$('#lessonList')).forEach(row=>row.hidden=!row.textContent.includes(e.target.value.trim())));
}
function questionTypeLabel(q){return q.typeLabel||typeNames[q.type]||'سؤال';}
function formatAnswer(q){if(q.type==='mcq'||q.type==='tf')return q.opts?.[Number(q.a)]??'';return Array.isArray(q.a)?q.a.join(' / '):String(q.a??'');}
function filteredBank(){
  const sid=state.activeSubject;const lesson=state.activeLesson;const kind=state.kindFilter;const term=state.bankSearch.trim().toLowerCase();
  return state.bank.filter(q=>(!sid||q.subject===sid)&&(lesson==='all'||q.lesson===lesson)&&(kind==='all'||q.type===kind)&&(!term||`${q.q} ${formatAnswer(q)} ${q.lessonTitle||''}`.toLowerCase().includes(term)));
}
function renderBank(){
  const s=subjectById(state.activeSubject);const lessons=lessonList(s.id);const rows=filteredBank();
  const cards=rows.slice(0,100).map((q,i)=>`<article class="question-card"><div class="question-card-top"><span class="pill">${esc(questionTypeLabel(q))}</span><span class="pill blue">${esc(q.unitTitle||'')}</span><span class="pill orange">${esc(q.lessonTitle||'')}</span></div><h3>${esc(q.q)}</h3>${q.type==='mcq'||q.type==='tf'?`<div class="q-opts">${(q.opts||[]).map(o=>`<div class="q-opt">${esc(o)}</div>`).join('')}</div>`:''}<details><summary class="text-link">عرض الإجابة النموذجية</summary><div class="q-answer"><b>الإجابة:</b> ${esc(formatAnswer(q))}<br>${esc(q.why||'')}</div></details></article>`).join('');
  const lessonOptions=lessons.map(l=>`<option value="${esc(l.id)}" ${state.activeLesson===l.id?'selected':''}>${esc(l.title)}</option>`).join('');
  shell(`<div class="page-heading"><div><span class="eyebrow">مكتبة الأسئلة</span><h1>${esc(s.name)}</h1><p>${rows.length.toLocaleString('ar-EG')} سؤالًا حسب الفلتر الحالي. الإجابات مخفية حتى تراجعها.</p></div><button class="primary-btn" data-action="start-practice" data-lesson="${esc(state.activeLesson)}">تدريب من هذه القائمة</button></div><div class="bank-toolbar"><input id="bankSearch" value="${esc(state.bankSearch)}" placeholder="ابحث في السؤال أو الإجابة أو الدرس..."><select id="bankLesson"><option value="all">كل الدروس</option>${lessonOptions}</select><select id="bankKind"><option value="all">كل الأنواع</option><option value="mcq" ${state.kindFilter==='mcq'?'selected':''}>اختيار من متعدد</option><option value="tf" ${state.kindFilter==='tf'?'selected':''}>صح أو خطأ</option><option value="fill" ${state.kindFilter==='fill'?'selected':''}>أكمل</option><option value="short" ${state.kindFilter==='short'?'selected':''}>كتابي</option><option value="why" ${state.kindFilter==='why'?'selected':''}>علّل</option><option value="explain" ${state.kindFilter==='explain'?'selected':''}>فسّر</option><option value="compare" ${state.kindFilter==='compare'?'selected':''}>قارن</option><option value="what" ${state.kindFilter==='what'?'selected':''}>ماذا يحدث؟</option><option value="apply" ${state.kindFilter==='apply'?'selected':''}>مسألة / تطبيق</option><option value="essay" ${state.kindFilter==='essay'?'selected':''}>سؤال مقالي</option></select></div><div class="question-list">${cards||'<div class="empty-state"><div class="empty-icon">⌕</div><h3>لا توجد أسئلة مطابقة</h3><p>جرّب تغيير كلمة البحث أو نوع السؤال.</p></div>'}</div>${rows.length>100?`<p class="muted small" style="text-align:center">يتم عرض أول 100 سؤال؛ استخدم البحث لتحديد سؤال بعينه.</p>`:''}`, 'بنك الأسئلة');
  $('#bankSearch').oninput=e=>{state.bankSearch=e.target.value;const selectionStart=e.target.selectionStart;renderBank();const input=$('#bankSearch');input.focus();input.setSelectionRange(selectionStart,selectionStart);};
  $('#bankLesson').onchange=e=>{state.activeLesson=e.target.value;renderBank();};
  $('#bankKind').onchange=e=>{state.kindFilter=e.target.value;renderBank();};
}
async function selectSubject(id){if(!subjectById(id))return;state.activeSubject=id;state.profile.subject_id=id;state.activeLesson='all';state.kindFilter='all';state.bankSearch='';try{await loadSubjectBank(id);state.page='subject';render();}catch(error){toast(error.message);}}
function startPractice(lesson='all'){
  const pool=state.bank.filter(q=>q.subject===state.activeSubject&&(lesson==='all'||q.lesson===lesson)&&(state.page!=='bank'||state.kindFilter==='all'||q.type===state.kindFilter));
  if(!pool.length){toast('لا توجد أسئلة لهذا الاختيار.');return;}
  const questions=shuffle(pool).slice(0,Math.min(10,pool.length));
  state.quiz={subject:state.activeSubject,lesson,questions,index:0,answers:[],selected:null,input:'',checked:false,busy:false};state.page='quiz';render();
}
function currentQuestion(){return state.quiz?.questions[state.quiz.index];}
function renderQuiz(){
  const quiz=state.quiz;if(!quiz){state.page='home';render();return;}
  const q=currentQuestion();const s=subjectById(quiz.subject);const progress=Math.round(((quiz.index+1)/quiz.questions.length)*100);const result=quiz.answers[quiz.index];
  let answerUI='';
  if(q.type==='mcq'||q.type==='tf')answerUI=`<div class="quiz-options">${(q.opts||[]).map((option,i)=>{let cls='quiz-option';if(quiz.selected===i)cls+=' selected';if(result&&result.correct&&i===q.a)cls+=' correct';return `<button type="button" class="${cls}" data-action="quiz-select" data-index="${i}" ${result?'disabled':''}><span class="letter">${['أ','ب','ج','د','هـ'][i]||i+1}</span><span>${esc(option)}</span></button>`;}).join('')}</div>`;
  else answerUI=`<div class="quiz-answer"><textarea id="quizText" maxlength="1800" placeholder="اكتب إجابتك بأسلوبك…" ${result?'disabled':''}>${esc(quiz.input)}</textarea></div>`;
  const feedback=result?`<div class="feedback ${result.score>=70?'good':result.score>=35?'partial':'bad'}"><b>${result.score>=70?'إجابة صحيحة ✓':result.score>=35?'إجابة قريبة وتحتاج تحسينًا':'لنراجعها معًا'}</b><div>${esc(result.explanation||'')}</div><small>الإجابة النموذجية: ${esc(formatAnswer(q))}${result.model_answer?` · إجابة مقترحة: ${esc(result.model_answer)}`:''} · تقييم Gemini: ${Number(result.score||0)}%</small></div>`:'';
  shell(`<div class="quiz-shell"><div class="page-heading"><div><span class="eyebrow">${s.icon} ${esc(s.name)}</span><h1>مساحة التدريب</h1><p>السؤال ${quiz.index+1} من ${quiz.questions.length} · ${esc(questionTypeLabel(q))}</p></div><button class="ghost-btn" data-action="quit-quiz">إنهاء التدريب</button></div><div class="quiz-progress"><span style="width:${progress}%"></span></div><section class="quiz-panel"><div class="quiz-meta"><span class="pill">${esc(q.unitTitle||'تدريب')}</span><span class="pill orange">${esc(q.diff==='easy'?'سهل':q.diff==='hard'?'تحدٍّ':'متوسط')}</span></div><h2 class="quiz-question">${esc(q.q)}</h2>${answerUI}${feedback}<div class="quiz-footer"><span class="muted small">${result?'راجع الملاحظة قبل الانتقال.':'اكتب ما تعرفه؛ سيقيّم Gemini المعنى لا تطابق الكلمات.'}</span>${result?`<button class="primary-btn" data-action="quiz-next">${quiz.index===quiz.questions.length-1?'عرض النتيجة':'السؤال التالي ←'}</button>`:`<button class="primary-btn" data-action="quiz-check" ${quiz.busy?'disabled':''}>${quiz.busy?'جارٍ التقييم…':'تحقق باستخدام Gemini'}</button>`}</div></section></div>`,'التدريب');
  $('#quizText')?.addEventListener('input',e=>{if(state.quiz)state.quiz.input=e.target.value;});
}
function expectedAnswer(q){return Array.isArray(q.a)?q.a.join(' أو '):String(q.a??'');}
async function aiRequest(task,body,options={}){
  if(!state.session?.access_token)throw new Error('انتهت جلسة الدخول. سجّل الدخول مجددًا.');
  const headers={apikey:SUPABASE_KEY,Authorization:`Bearer ${state.session.access_token}`};
  let requestBody=body;
  if(!(body instanceof FormData)) {headers['Content-Type']='application/json';requestBody=JSON.stringify(body||{});}
  const response=await fetch(`/api/ai?task=${encodeURIComponent(task)}`,{method:'POST',headers,body:requestBody,signal:AbortSignal.timeout(options.timeout||70000)});
  const text=await response.text();let data={};try{data=text?JSON.parse(text):{};}catch{data={error:text};}
  if(!response.ok)throw new Error(data.error||data.message||`تعذر الاتصال بمساعد الذكاء الاصطناعي (${response.status}).`);
  return data;
}
async function checkQuizAnswer(){
  const quiz=state.quiz;if(!quiz||quiz.checked||quiz.busy)return;const q=currentQuestion();
  if(q.type==='mcq'||q.type==='tf'){
    if(quiz.selected===null){toast('اختر إجابة أولًا.');return;}
    const correct=Number(quiz.selected)===Number(q.a);
    quiz.answers[quiz.index]={correct,score:correct?100:0,explanation:q.why|| (correct?'اختيار صحيح.':'راجع الفكرة الأساسية.'),model_answer:formatAnswer(q),student_answer:q.opts[quiz.selected]};
    quiz.checked=true;renderQuiz();return;
  }
  if(!String(quiz.input||'').trim()){toast('اكتب إجابتك أولًا.');return;}
  quiz.busy=true;renderQuiz();
  try{
    const data=await aiRequest('grade',{
      question:q.q,answer:quiz.input,expected:expectedAnswer(q),context:q.why||'',
      subject:subjectById(q.subject)?.name||'',lesson:q.lessonTitle||'',type:q.type
    },{timeout:65000});
    const grade=data.data||data;
    const score=Math.max(0,Math.min(100,Number(grade.score)||0));
    const correct=grade.verdict==='correct'||score>=75;
    quiz.answers[quiz.index]={correct,score,explanation:grade.explanation||'',model_answer:grade.model_answer||'',student_answer:quiz.input,verdict:grade.verdict||'uncertain'};
    quiz.checked=true;
  }catch(error){toast(error.message||'تعذر تقييم الإجابة.');}
  finally{quiz.busy=false;renderQuiz();}
}
async function finishQuiz(){
  const quiz=state.quiz;if(!quiz)return;const results=quiz.answers;const solved=quiz.questions.length;const correct=results.filter(x=>x?.correct).length;
  const wrong=solved-correct;let award={points:0,xp:0};
  try{
    const response=await rpc('record_practice_result',{p_subject:quiz.subject,p_solved:solved,p_correct:correct});
    award=Array.isArray(response)?response[0]||award:response||award;
    await loadProfile();
  }catch(error){console.error(error);toast(`تم احتساب النتيجة محليًا، لكن تعذر حفظ النقاط: ${error.message}`);}
  state.lastResult={subject:quiz.subject,solved,correct,wrong,score:Math.round((correct/Math.max(1,solved))*100),points:award.points_delta??award.points_earned??0,xp:award.xp_delta??award.xp_earned??0,answers:quiz.questions.map((q,i)=>({q:q.q,answer:quiz.answers[i],expected:formatAnswer(q),type:q.type,why:q.why}))};
  state.quiz=null;state.page='result';render();
}
function renderResult(){
  const r=state.lastResult;if(!r){state.page='home';render();return;}
  const cards=r.answers.map((x,i)=>`<article class="question-card"><div class="question-card-top"><span class="pill ${x.answer?.correct?'':'orange'}">${x.answer?.correct?'صحيح':'راجعها'}</span><span class="pill blue">${Number(x.answer?.score||0)}%</span></div><h3>${i+1}. ${esc(x.q)}</h3><div class="q-answer">إجابتك: ${esc(x.answer?.student_answer||'—')}<br>الإجابة النموذجية: ${esc(x.expected)}<br>${esc(x.answer?.explanation||x.why||'')}</div></article>`).join('');
  shell(`<section class="result-hero"><div class="result-percent">${r.score}%</div><h2>${r.score>=90?'إتقان رائع!':r.score>=70?'تقدم جميل!':'كل محاولة تقرّبك من الفهم.'}</h2><p>${esc(subjectById(r.subject).name)} · ${r.solved} أسئلة</p></section><div class="result-grid"><div class="result-card"><strong>${r.correct}/${r.solved}</strong><small>إجابات صحيحة</small></div><div class="result-card"><strong>${r.points>=0?'+':''}${r.points}</strong><small>النقاط</small></div><div class="result-card"><strong>+${r.xp}</strong><small>خبرة XP</small></div></div><div class="page-heading"><div><h1>مراجعة إجاباتك</h1><p>اقرأ الملاحظات لتعرف ما أتقنته وما يحتاج إلى مراجعة.</p></div><button class="primary-btn" data-page="subjects">تدريب آخر</button></div><div class="question-list">${cards}</div>`, 'نتيجة التدريب');
}

async function getOrCreateAiThread(){
  if(state.aiThreadId)return state.aiThreadId;
  const rows=await db('ai_threads','select=id,title,updated_at&order=updated_at.desc&limit=1');
  if(rows?.length)state.aiThreadId=rows[0].id;
  else{
    const created=await db('ai_threads','select=id',{method:'POST',prefer:'return=representation',body:{title:'محادثة سراج',user_id:currentId()}});
    state.aiThreadId=created?.[0]?.id;
  }
  if(state.aiThreadId){const msgs=await db('ai_messages',`select=id,role,content,created_at&thread_id=eq.${encodeURIComponent(state.aiThreadId)}&order=created_at.asc&limit=80`);state.aiMessages=msgs||[];}
  return state.aiThreadId;
}
function renderAiMessages(){
  if(!state.aiMessages.length)return `<div class="ai-welcome"><img src="mascot-owl.webp" alt="سراج"><h2>أهلًا، أنا سراج ✦</h2><p>اسألني عن درس، اطلب تبسيط فكرة، أو أرسل صورة صفحة دراسية. سأحاول أن أوضح لك خطوة بخطوة بدل الاكتفاء بإجابة قصيرة.</p><div class="prompt-chips"><button class="prompt-chip" data-prompt="اشرح لي فكرة صعبة بطريقة سهلة مع مثال." >اشرح فكرة صعبة</button><button class="prompt-chip" data-prompt="اختبرني بخمسة أسئلة عن آخر درس درستُه." >اختبرني</button><button class="prompt-chip" data-prompt="ساعدني في وضع خطة مراجعة قصيرة لهذا الأسبوع." >خطة مراجعة</button></div></div>`;
  return state.aiMessages.map(m=>`<div class="ai-message ${m.role==='user'?'user':'assistant'}">${esc(m.content)}<time>${nowText(m.created_at)}</time></div>`).join('');
}
async function renderAi(){
  shell(`<div class="page-heading"><div><span class="eyebrow">✦ مساحة تفكير ومذاكرة</span><h1>مساعد سراج</h1><p>محادثة تعليمية جديدة بهوية مختلفة، مع حفظ سجل محادثتك في حسابك.</p></div><button class="ghost-btn" data-action="new-ai-thread">محادثة جديدة +</button></div><div class="ai-layout"><section class="ai-workspace"><header class="ai-top"><span class="ai-status">✦</span><div><strong>سراج · المساعد الدراسي</strong><small>متصل بخدمة Gemini عبر Nox</small></div><span class="pill">خاص بحسابك</span></header><div class="ai-messages" id="aiMessages"><div class="loading-inline"><span class="spinner"></span> جارٍ تحميل المحادثة…</div></div><form class="ai-composer" id="aiForm"><label class="ghost-btn" for="aiImage" title="إرفاق صورة">＋</label><input id="aiImage" type="file" accept="image/png,image/jpeg,image/webp" hidden><textarea id="aiInput" rows="1" placeholder="اسأل سراج عن أي فكرة دراسية…" maxlength="5000"></textarea><button class="primary-btn" type="submit">إرسال ↑</button></form></section><aside class="ai-side"><img src="mascot-owl.webp" alt="سراج — اضغط للتفاعل" data-action="mascot-talk" role="button" tabindex="0"><h3>كيف يساعدك سراج؟</h3><p id="mascotAiLine">اضغط على سراج لتسمع نصيحة دراسية صغيرة.</p><div class="tip">✦ اطلب مثالًا من حياتك اليومية.</div><div class="tip">✦ أرفق صورة من صفحة الدرس لتحليلها.</div><div class="tip">✦ اكتب ما لم تفهمه تحديدًا.</div></aside></div>`,'مساعد سراج');
  const messageArea=$('#aiMessages');
  try{await getOrCreateAiThread();if(state.page!=='ai')return;messageArea.innerHTML=renderAiMessages();messageArea.scrollTop=messageArea.scrollHeight;}catch(error){messageArea.innerHTML=`<div class="empty-state"><h3>تعذر تحميل المحادثة</h3><p>${esc(error.message)}</p></div>`;}
  $('#aiForm').onsubmit=sendAiMessage;
  $('#aiImage').onchange=e=>{state.aiFile=e.target.files?.[0]||null;toast(state.aiFile?`تم إرفاق ${state.aiFile.name}`:'');};
  $$('#aiInput').forEach(input=>input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('#aiForm').requestSubmit();}}));
}
async function sendAiMessage(event){
  event.preventDefault();if(state.aiBusy)return;const input=$('#aiInput');const text=input.value.trim();const file=state.aiFile;
  if(!text&&!file){toast('اكتب سؤالك أو أرفق صورة.');return;}
  state.aiBusy=true;const form=$('#aiForm');const submit=$('button[type="submit"]',form);submit.disabled=true;
  const messages=$('#aiMessages');const temp=document.createElement('div');temp.className='ai-message user';temp.textContent=text||(file?'حلّل الصورة المرفقة.':'');messages.appendChild(temp);
  const loading=document.createElement('div');loading.className='loading-inline';loading.innerHTML='<span class="spinner"></span> سراج يجهّز الإجابة…';messages.appendChild(loading);messages.scrollTop=messages.scrollHeight;
  input.value='';
  try{
    await db('ai_messages','',{method:'POST',prefer:'return=minimal',body:{thread_id:state.aiThreadId,user_id:currentId(),role:'user',content:text||(file?'حلّل الصورة المرفقة.':'')}});
    let result;
    if(file){
      const body=new FormData();body.append('message',text);body.append('image',file,file.name);result=await aiRequest('chat',body,{timeout:70000});
    }else{
      const history=state.aiMessages.slice(-10).map(m=>({role:m.role,content:m.content}));
      result=await aiRequest('chat',{message:text,history},{timeout:70000});
    }
    const reply=String(result.reply||result.response||'لم تصل إجابة قابلة للعرض.');
    await db('ai_messages','',{method:'POST',prefer:'return=minimal',body:{thread_id:state.aiThreadId,user_id:currentId(),role:'assistant',content:reply}});
    await db('ai_threads',`id=eq.${encodeURIComponent(state.aiThreadId)}`,{method:'PATCH',prefer:'return=minimal',body:{updated_at:new Date().toISOString(),title:(text||'محادثة صورة').slice(0,70)}});
    state.aiMessages.push({role:'user',content:text||(file?'حلّل الصورة المرفقة.':''),created_at:new Date().toISOString()},{role:'assistant',content:reply,created_at:new Date().toISOString()});
    if(state.aiMessages.length>80)state.aiMessages=state.aiMessages.slice(-80);
    messages.innerHTML=renderAiMessages();messages.scrollTop=messages.scrollHeight;
    if(file){state.aiFile=null;$('#aiImage').value='';}
  }catch(error){loading.textContent=error.message||'تعذر الحصول على إجابة.';toast(error.message||'تعذر إرسال الرسالة.');}
  finally{state.aiBusy=false;submit.disabled=false;input.focus();}
}
async function newAiThread(){
  try{
    const created=await db('ai_threads','select=id',{method:'POST',prefer:'return=representation',body:{title:'محادثة جديدة',user_id:currentId()}});
    state.aiThreadId=created?.[0]?.id||null;state.aiMessages=[];renderAi();
  }catch(error){toast(error.message);}
}

async function loadContacts(){
  const role=state.profile.role;let query='select=id,full_name,gender,role,subject_id,classroom,avatar&order=full_name.asc&limit=150';
  if(role==='teacher')query+='&role=eq.student';
  else if(role==='developer')query+='&role=in.(teacher,student)';
  else query+='&role=eq.teacher';
  if(role!=='developer')query+=`&gender=eq.${encodeURIComponent(state.profile.gender)}`;
  state.contacts=await db('profiles',query);
}
function renderMessages(){
  const title=state.profile.role==='teacher'?'طلاب مجموعتك الدراسية':'المعلمون المتاحون لك';
  const contacts=state.contacts.map(c=>`<button class="contact-card ${state.counterpart?.id===c.id?'active':''}" data-action="select-contact" data-id="${c.id}"><span class="avatar">${esc((c.full_name||'م').slice(0,1))}</span><span><strong>${esc(c.full_name||'مستخدم')}</strong><small>${roleName(c.role)} · ${esc(c.subject_id||'')}</small></span></button>`).join('');
  const current=state.counterpart;
  const messages=state.teacherMessages.map(m=>`<div class="message-bubble ${m.sender_id===currentId()?'mine':'theirs'}">${esc(m.body)}<time>${nowText(m.created_at)}</time></div>`).join('');
  shell(`<div class="page-heading"><div><span class="eyebrow">مراسلات تعليمية</span><h1>${state.profile.role==='teacher'?'رسائل الطلاب':'التواصل مع المعلم'}</h1><p>المحادثات النصية محصورة بين الطالب ومعلم من المجموعة نفسها، ولا توجد مراسلة خاصة بين الطلاب.</p></div></div><div class="teacher-layout"><section class="card contact-list"><div class="section-title"><h2>${title}</h2></div>${contacts||'<div class="empty-state"><div class="empty-icon">✉</div><h3>لا توجد حسابات متاحة الآن</h3><p>سيظهر المعلمون بعد إنشاء حساباتهم ودعوتهم من لوحة Supabase.</p></div>'}</section><section class="card messages-panel">${current?`<header class="ai-top"><span class="avatar">${esc((current.full_name||'م').slice(0,1))}</span><div><strong>${esc(current.full_name)}</strong><small>${roleName(current.role)} · مراسلة آمنة</small></div></header><div class="message-list" id="teacherMessageList">${messages||'<div class="empty-state"><h3>ابدأ بسؤال واضح</h3><p>اكتب استفسارك الدراسي أو ردّ على سؤال الطالب.</p></div>'}</div><form class="message-compose" id="teacherMessageForm"><input id="teacherMessageInput" maxlength="1500" placeholder="اكتب رسالتك التعليمية…" required><button class="primary-btn" type="submit">إرسال</button></form>`:`<div class="empty-state" style="margin:auto;border:0"><div class="empty-icon">☝</div><h3>اختر محادثة</h3><p>اختر اسمًا من القائمة لعرض الرسائل أو بدء محادثة.</p></div>`}</section></div>`,'المراسلات');
  if(current){const list=$('#teacherMessageList');if(list)list.scrollTop=list.scrollHeight;$('#teacherMessageForm').onsubmit=sendTeacherMessage;}
}
async function openMessages(){
  try{await loadContacts();if(state.counterpart&&!state.contacts.some(c=>c.id===state.counterpart.id))state.counterpart=null;if(state.counterpart)await loadTeacherMessages();renderMessages();}
  catch(error){shell(`<div class="empty-state"><h3>تعذر تحميل المراسلات</h3><p>${esc(error.message)}</p></div>`,'المراسلات');}
}
async function loadTeacherMessages(){
  if(!state.counterpart)return;
  const me=currentId(),other=state.counterpart.id;
  const filter=`(and(sender_id.eq.${me},receiver_id.eq.${other}),and(sender_id.eq.${other},receiver_id.eq.${me}))`;
  state.teacherMessages=await db('teacher_messages',`select=id,sender_id,receiver_id,body,created_at,read_at&or=${encodeURIComponent(filter)}&order=created_at.asc&limit=300`);
}
async function sendTeacherMessage(event){
  event.preventDefault();const input=$('#teacherMessageInput');const body=input.value.trim();if(!body||!state.counterpart)return;
  try{
    await db('teacher_messages','',{method:'POST',prefer:'return=minimal',body:{sender_id:currentId(),receiver_id:state.counterpart.id,body}});
    input.value='';await loadTeacherMessages();renderMessages();
  }catch(error){toast(error.message||'تعذر إرسال الرسالة.');}
}
async function selectContact(id){
  state.counterpart=state.contacts.find(c=>c.id===id)||null;
  if(!state.counterpart)return;
  try{await loadTeacherMessages();renderMessages();}catch(error){toast(error.message);}
}

async function renderTeacherQuestions(){
  if(!['teacher','developer'].includes(state.profile?.role)){toast('هذه الصفحة مخصصة للمعلمين.');state.page='home';render();return;}
  await loadSubjectBank(state.teacherQuestionSubject);
  const s=subjectById(state.teacherQuestionSubject);const term=state.teacherQuestionSearch.toLowerCase();
  const rows=state.bank.filter(q=>q.subject===s.id&&(!term||`${q.q} ${q.lessonTitle||''}`.toLowerCase().includes(term))).slice(0,70);
  const editor=state.editingQuestion;
  const options=SUBJECTS.map(x=>`<option value="${x.id}" ${s.id===x.id?'selected':''}>${esc(x.name)}</option>`).join('');
  const lessonOptions=lessonList(s.id).map(l=>`<option value="${l.id}" ${editor?.lesson===l.id?'selected':''}>${esc(l.title)}</option>`).join('');
  const list=rows.map(q=>`<article class="teacher-q-row"><div><strong>${esc(q.q)}</strong><small>${esc(questionTypeLabel(q))} · ${esc(q.lessonTitle||'')}</small></div><button class="ghost-btn" data-action="edit-question" data-id="${q.id}">تعديل</button></article>`).join('');
  shell(`<div class="page-heading"><div><span class="eyebrow">لوحة المعلم</span><h1>إدارة بنك الأسئلة</h1><p>أضف سؤالًا أو عدّل أي سؤال موجود؛ تحفظ التعديلات في Supabase وتظهر للطلاب دون تغيير ملفات الموقع.</p></div><button class="primary-btn" data-action="new-question">+ سؤال جديد</button></div><div class="teacher-toolbar"><select id="teacherSubject">${options}</select><input id="teacherQSearch" value="${esc(state.teacherQuestionSearch)}" placeholder="ابحث في كل أسئلة المادة" style="flex:1;min-width:180px;padding:10px;border:1px solid var(--line);border-radius:12px;background:var(--paper)"></div><div class="teacher-layout"><section class="card section-card"><div class="section-title"><div><h2>${editor?'تحرير السؤال':'إضافة / تعديل سؤال'}</h2><p>كل حقل مستقل وواضح.</p></div></div><form id="teacherQForm"><div class="editor-grid"><div class="form-field"><label>المادة</label><select name="subject">${options}</select></div><div class="form-field"><label>الدرس</label><select name="lesson">${lessonOptions}</select></div><div class="form-field"><label>نوع السؤال</label><select name="type"><option value="mcq" ${editor?.type==='mcq'?'selected':''}>اختيار من متعدد</option><option value="tf" ${editor?.type==='tf'?'selected':''}>صح أو خطأ</option><option value="fill" ${editor?.type==='fill'?'selected':''}>أكمل</option><option value="short" ${editor?.type==='short'?'selected':''}>إجابة كتابية</option><option value="why" ${editor?.type==='why'?'selected':''}>علّل</option><option value="explain" ${editor?.type==='explain'?'selected':''}>فسّر</option><option value="compare" ${editor?.type==='compare'?'selected':''}>قارن</option><option value="what" ${editor?.type==='what'?'selected':''}>ماذا يحدث؟</option><option value="apply" ${editor?.type==='apply'?'selected':''}>مسألة / تطبيق</option><option value="essay" ${editor?.type==='essay'?'selected':''}>سؤال مقالي</option></select></div><div class="form-field"><label>مستوى الصعوبة</label><select name="diff"><option value="easy">سهل</option><option value="medium" selected>متوسط</option><option value="hard">تحدٍّ</option></select></div><div class="form-field editor-full"><label>نص السؤال</label><textarea name="q" required maxlength="1500" placeholder="اكتب السؤال بوضوح">${esc(editor?.q||'')}</textarea></div><div class="form-field editor-full"><label>الاختيارات — ضع كل اختيار في سطر (للاختيار المتعدد)</label><textarea name="opts" placeholder="الخيار الأول&#10;الخيار الثاني&#10;الخيار الثالث">${esc((editor?.opts||[]).join('\n'))}</textarea></div><div class="form-field editor-full"><label>الإجابة النموذجية / رقم الاختيار (يبدأ من 1)</label><input name="answer" required value="${esc(editor?(editor.type==='mcq'||editor.type==='tf'?String(Number(editor.a)+1):expectedAnswer(editor)):'')}" placeholder="الإجابة أو رقم الاختيار"></div><div class="form-field editor-full"><label>التفسير أو سبب الإجابة</label><textarea name="why" placeholder="اشرح سبب صحة الإجابة">${esc(editor?.why||'')}</textarea></div></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="primary-btn" type="submit">حفظ السؤال</button>${editor?`<button class="ghost-btn" type="button" data-action="cancel-edit">إلغاء التحرير</button>`:''}</div></form></section><section class="card section-card"><div class="section-title"><div><h2>أسئلة ${esc(s.name)}</h2><p>${rows.length} سؤالًا ظاهرًا من نتائج البحث.</p></div></div>${list||'<div class="empty-state"><h3>لا توجد نتائج</h3></div>'}</section></div>`,'إدارة الأسئلة');
  $('#teacherSubject').onchange=async e=>{state.teacherQuestionSubject=e.target.value;state.editingQuestion=null;await renderTeacherQuestions();};
  $('#teacherQSearch').oninput=e=>{state.teacherQuestionSearch=e.target.value;const cursor=e.target.selectionStart;renderTeacherQuestions();const input=$('#teacherQSearch');input.focus();input.setSelectionRange(cursor,cursor);};
  $('#teacherQForm').onsubmit=saveTeacherQuestion;
}
function questionId(q){return q.id||`${q.subject}-${q.lesson}-${crypto.randomUUID()}`;}
function editQuestion(id){state.editingQuestion=state.bank.find(q=>q.id===id)||null;if(!state.editingQuestion){toast('لم أجد السؤال المطلوب.');return;}state.teacherQuestionSubject=state.editingQuestion.subject;renderTeacherQuestions();}
function newQuestion(){state.editingQuestion=null;renderTeacherQuestions();}
async function saveTeacherQuestion(event){
  event.preventDefault();const form=event.currentTarget;const data=new FormData(form);const type=String(data.get('type'));const subject=String(data.get('subject'));const lesson=String(data.get('lesson'));const q=String(data.get('q')||'').trim();const opts=String(data.get('opts')||'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);const answer=String(data.get('answer')||'').trim();const why=String(data.get('why')||'').trim();
  if(!q||!answer){toast('اكتب السؤال والإجابة النموذجية.');return;}
  let a=answer;if(type==='mcq'||type==='tf'){const index=Number(answer)-1;if(!Number.isInteger(index)||index<0||index>=opts.length){toast('اكتب رقم اختيار صحيحًا يبدأ من 1.');return;}a=index;if(type==='tf'&&opts.length!==2){toast('سؤال صح أو خطأ يحتاج اختيارين.');return;}}
  if(type==='mcq'&&opts.length<2){toast('أضف اختيارين على الأقل.');return;}
  const id=state.editingQuestion?.id||`custom-${uid()}`;
  const base={id,subject,lesson,unit:lessonList(subject).find(x=>x.id===lesson)?.unitId||'',q,type,opts,a,why,diff:String(data.get('diff')||'medium'),typeLabel:typeNames[type],selfCheck:false,lessonTitle:lessonList(subject).find(x=>x.id===lesson)?.title||'',unitTitle:lessonList(subject).find(x=>x.id===lesson)?.unit||''};
  try{
    await db('teacher_questions','on_conflict=question_key',{method:'POST',prefer:'resolution=merge-duplicates,return=minimal',body:{question_key:id,subject_id:subject,lesson_id:lesson,payload:base,is_active:true,created_by:currentId()}});
    state.editingQuestion=null;await loadQuestionOverrides();toast('تم حفظ السؤال في بنك المنصة.');renderTeacherQuestions();
  }catch(error){toast(error.message||'تعذر حفظ السؤال. تأكد من تشغيل SQL.');}
}

async function renderLeaderboard(){
  try{
    const rows=await rpc('get_leaderboard',{});
    const list=(rows||[]).map((r,i)=>`<div class="rank-row"><span class="rank-num">${i+1}</span><span class="rank-info"><strong>${esc(r.full_name||'طالب')}</strong><small>${rankOf(r.points)} · ${Number(r.xp||0)} XP</small></span><span class="rank-score">${r.role==='developer'?'∞':Number(r.points||0).toLocaleString('ar-EG')} ✦</span></div>`).join('');
    shell(`<div class="page-heading"><div><span class="eyebrow">تقدّمك بين زملائك</span><h1>لوحة المتصدرين</h1><p>يتم عرض الطلاب ضمن المجموعة ذات الجنس نفسه، مع احتساب النقاط من قاعدة البيانات.</p></div></div><section class="card section-card">${list||'<div class="empty-state"><h3>لا توجد نتائج حتى الآن</h3><p>ابدأ التدريب لتظهر هنا.</p></div>'}</section>`,'التصنيف');
  }catch(error){shell(`<div class="empty-state"><h3>تعذر تحميل التصنيف</h3><p>${esc(error.message)}</p></div>`,'التصنيف');}
}
function renderProfile(){
  const p=state.profile||{};shell(`<div class="page-heading"><div><span class="eyebrow">ملفك الدراسي</span><h1>حسابي</h1><p>البيانات الأساسية محفوظة في Supabase، والنقاط تُسجّل عبر مسار مخصص في قاعدة البيانات.</p></div></div><section class="profile-hero"><span class="avatar">${esc((p.full_name||'م').slice(0,1))}</span><div><h2>${esc(p.full_name||'مستخدم')}</h2><p>${esc(p.email||'')} · ${roleName(p.role)} · ${esc(p.gender==='male'?'ذكر':'أنثى')}</p></div></section><div class="stat-strip"><div class="stat-tile"><strong>${pointsLabel()}</strong><small>النقاط</small></div><div class="stat-tile"><strong>${Number(p.xp||0)}</strong><small>XP</small></div><div class="stat-tile"><strong>${rankOf(p.points)}</strong><small>الرتبة</small></div><div class="stat-tile"><strong>${Number(p.streak||0)}</strong><small>الاستمرارية</small></div></div><section class="card section-card"><div class="section-title"><div><h2>تعديل الملف الشخصي</h2><p>لا يمكنك تعديل الدور أو الجنس أو النقاط من هذه الصفحة.</p></div></div><form id="profileForm"><div class="editor-grid"><div class="form-field"><label>الاسم الظاهر</label><input name="full_name" maxlength="60" required value="${esc(p.full_name||'')}"></div><div class="form-field"><label>الصف والفصل</label><input name="classroom" maxlength="60" value="${esc(p.classroom||'')}"></div><div class="form-field editor-full"><label>نبذة قصيرة</label><textarea name="bio" maxlength="240">${esc(p.bio||'')}</textarea></div></div><button class="primary-btn" type="submit">حفظ البيانات</button></form></section>`,'حسابي');
  $('#profileForm').onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{const rows=await db('profiles',`id=eq.${currentId()}`,{method:'PATCH',prefer:'return=representation',body:{full_name:String(fd.get('full_name')).trim(),classroom:String(fd.get('classroom')||'').trim(),bio:String(fd.get('bio')||'').trim()}});if(rows?.[0])state.profile={...state.profile,...rows[0]};renderProfile();toast('تم حفظ بياناتك.');}catch(error){toast(error.message);}};
}
async function renderAdmin(){
  if(state.profile?.role!=='developer'){state.page='home';render();return;}
  let counts={students:'—',teachers:'—',questions:Number(state.totalQuestions||state.bank.length)};
  try{const rows=await db('profiles','select=role,gender&limit=3000');counts.students=rows.filter(x=>x.role==='student').length;counts.teachers=rows.filter(x=>x.role==='teacher').length;}catch{}
  shell(`<div class="page-heading"><div><span class="eyebrow">مساحة المطوّر</span><h1>إدارة المنصة</h1><p>صلاحيات المطوّر مخصصة للحساب المعتمد في قاعدة البيانات.</p></div></div><div class="stat-strip"><div class="stat-tile"><strong>${counts.students}</strong><small>طلاب</small></div><div class="stat-tile"><strong>${counts.teachers}</strong><small>معلمون</small></div><div class="stat-tile"><strong>${counts.questions.toLocaleString('ar-EG')}</strong><small>سؤال في المكتبة</small></div><div class="stat-tile"><strong>∞</strong><small>نقاط المطوّر</small></div></div><section class="card section-card"><h2 style="font:800 15px var(--display)">إدارة المعلمين</h2><p class="muted small" style="line-height:2">أضف المعلمين من ملف SQL المرفق عبر Supabase SQL Editor في جدول teacher_invites. بعد ذلك يسجل المعلم بالبريد المدعو إليه، ويُمنح دور المعلم تلقائيًا. لا تضع كلمات المرور في ملفات الموقع.</p><a class="secondary-btn" href="database/teacher-accounts.sql" download>تحميل قالب دعوات المعلمين SQL</a></section>`,'إدارة المنصة');
}
function toggleTheme(){state.theme=state.theme==='dark'?'light':'dark';document.body.classList.toggle('dark',state.theme==='dark');try{localStorage.setItem(THEME_KEY,state.theme);}catch{}if(state.page==='home')renderHome();else render();}
function render(){document.body.classList.toggle('dark',state.theme==='dark');if(!state.profile){renderLogin();return;}if(!state.profile.gender){state.page='gender-setup';renderGenderSetup();return;}switch(state.page){case'gender-setup':renderGenderSetup();break;case'home':renderHome();break;case'subjects':renderSubjects();break;case'subject':renderSubject();break;case'bank':renderBank();break;case'quiz':renderQuiz();break;case'result':renderResult();break;case'ai':renderAi();break;case'messages':openMessages();break;case'teacher-questions':renderTeacherQuestions();break;case'leaderboard':renderLeaderboard();break;case'profile':renderProfile();break;case'admin':renderAdmin();break;default:state.page='home';renderHome();}}

app.addEventListener('click',async event=>{
  const pageButton=event.target.closest('[data-page]');
  if(pageButton){state.page=pageButton.dataset.page;state.sidebarOpen=false;state.counterpart=null;if(state.page==='subjects')state.activeSubject=state.profile.subject_id||'arabic';render();return;}
  const prompt=event.target.closest('[data-prompt]');if(prompt){$('#aiInput').value=prompt.dataset.prompt;$('#aiInput').focus();return;}
  const actionButton=event.target.closest('[data-action]');if(!actionButton)return;
  const action=actionButton.dataset.action;
  try{
    if(action==='toggle-menu'){state.sidebarOpen=!state.sidebarOpen;$('.sidebar')?.classList.toggle('open',state.sidebarOpen);$('.mobile-overlay')?.classList.toggle('show',state.sidebarOpen);return;}
    if(action==='close-menu'){state.sidebarOpen=false;$('.sidebar')?.classList.remove('open');$('.mobile-overlay')?.classList.remove('show');return;}
    if(action==='theme'){toggleTheme();return;}
    if(action==='logout'){await signOut();return;}
    if(action==='mascot-talk'){state.mascotIndex++;const line=['ابدأ بسؤال صغير، ثم نبني عليه.','جرّب أن تشرح الفكرة بصوتك؛ هذا يساعدك على تذكرها.','لا تحفظ النتيجة فقط، افهم كيف وصلت إليها.','خذ استراحة قصيرة ثم ارجع للمسألة بعين جديدة.'][state.mascotIndex%4];const tip=$('#mascotTip');const aiLine=$('#mascotAiLine');if(tip)tip.textContent=line;if(aiLine)aiLine.textContent=line;return;}
    if(action==='select-subject'){await selectSubject(actionButton.dataset.subject);return;}
    if(action==='open-lesson'){state.activeLesson=actionButton.dataset.lesson;state.kindFilter='all';state.bankSearch='';state.page='bank';render();return;}
    if(action==='open-bank'){state.activeLesson='all';state.kindFilter=actionButton.dataset.kind||'all';state.bankSearch='';state.page='bank';render();return;}
    if(action==='start-practice'){startPractice(actionButton.dataset.lesson||'all');return;}
    if(action==='quiz-select'){if(state.quiz&&!state.quiz.checked){state.quiz.selected=Number(actionButton.dataset.index);renderQuiz();}return;}
    if(action==='quiz-check'){await checkQuizAnswer();return;}
    if(action==='quiz-next'){if(state.quiz.index<state.quiz.questions.length-1){state.quiz.index++;state.quiz.selected=null;state.quiz.input='';state.quiz.checked=false;renderQuiz();}else await finishQuiz();return;}
    if(action==='quit-quiz'){if(confirm('هل تريد إنهاء التدريب الآن؟ لن تُحفظ نتيجة غير مكتملة.')){state.quiz=null;state.page='subjects';render();}return;}
    if(action==='new-ai-thread'){await newAiThread();return;}
    if(action==='select-contact'){await selectContact(actionButton.dataset.id);return;}
    if(action==='edit-question'){editQuestion(actionButton.dataset.id);return;}
    if(action==='new-question'){state.editingQuestion=null;renderTeacherQuestions();return;}
    if(action==='cancel-edit'){state.editingQuestion=null;renderTeacherQuestions();return;}
  }catch(error){console.error(error);toast(error.message||'حدث خطأ غير متوقع.');}
});

// The teacher form reloads lesson choices when the selected subject changes.
app.addEventListener('change',event=>{
  if(event.target?.name==='subject' && $('#teacherQForm')){
    const select=$('select[name="lesson"]');const sid=event.target.value;
    if(select)select.innerHTML=lessonList(sid).map(l=>`<option value="${l.id}">${esc(l.title)}</option>`).join('');
  }
});

await boot();
