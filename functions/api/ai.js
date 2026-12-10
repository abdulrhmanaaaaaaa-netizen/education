// Cloudflare Pages Function: /api/ai
// يعمل على الخادم فقط؛ لا يتم إرسال مفتاح Nox إلى المتصفح.
const SUPABASE_URL = 'https://okarfvmvlnvepychdbgv.supabase.co';
const NOX_BASE = 'https://nox.bmg-inc.web.id';
const NOX_API_KEY = 'nox_OWTBt9ub5lsL7tvw3uozRQiDaxrIUSwDPb-KIQio9DfkX8z8Gs7F';
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 300 * 1024;
const MAX_PROMPT_LENGTH = 26000;

const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: HEADERS });
}
function fail(message, status = 400) {
  const error = new Error(message);
  error.statusCode = status;
  return error;
}

async function verifyStudent(request) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  const publishableKey = request.headers.get('apikey');
  if (!token || !publishableKey) throw fail('سجّل الدخول أولًا لاستخدام مساعد الذكاء الاصطناعي.', 401);

  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(9000)
    });
  } catch {
    throw fail('تعذر الاتصال بخدمة التحقق من Supabase.', 502);
  }
  if (!response.ok) throw fail('جلسة الدخول غير صالحة أو انتهت. سجّل الدخول مجددًا.', 401);
  const user = await response.json().catch(() => null);
  if (!user?.id) throw fail('تعذر التحقق من حسابك.', 401);
  return user;
}

async function readJson(request, limit = 256 * 1024) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > limit) throw fail('حجم الطلب أكبر من الحد المسموح.', 413);
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > limit) throw fail('حجم الطلب أكبر من الحد المسموح.', 413);
  try { return JSON.parse(raw); }
  catch { throw fail('صيغة الطلب غير صحيحة.', 400); }
}

function bytesToBase64(bytes) {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function parseImageForm(request) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > MAX_BODY_BYTES) throw fail('حجم الصورة أكبر من 10 ميجابايت. اختر صورة أصغر.', 413);
  let form;
  try { form = await request.formData(); }
  catch { throw fail('تعذر قراءة الصورة المرفقة.', 400); }
  const message = String(form.get('message') || '').trim().slice(0, 5000);
  const image = form.get('image');
  if (!image || typeof image.arrayBuffer !== 'function') throw fail('لم يتم إرفاق صورة صالحة.', 400);
  if (image.size > MAX_IMAGE_BYTES) throw fail('حجم الصورة يتجاوز 10 ميجابايت.', 413);
  const mime = String(image.type || '').toLowerCase();
  if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime)) {
    throw fail('يدعم التحليل صور JPG وPNG وWEBP فقط.', 415);
  }
  return { message, image, mime: mime === 'image/jpg' ? 'image/jpeg' : mime };
}

async function callNox(path, payload, timeoutMs = 22000) {
  if (!NOX_API_KEY) throw fail('مفتاح Nox غير مضبوط في وظيفة الخادم.', 503);
  let response;
  try {
    response = await fetch(`${NOX_BASE}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${NOX_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw fail(timedOut ? 'انتهت مهلة الاتصال بخدمة الذكاء الاصطناعي.' : 'تعذر الاتصال بخدمة Nox.', timedOut ? 504 : 502);
  }

  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; }
  catch { throw fail('أعادت خدمة Nox استجابة غير قابلة للقراءة.', 502); }

  if (!response.ok || data?.success === false || data?.error) {
    if (response.status === 401) throw fail('رفضت Nox مفتاح API. تحقق من المفتاح أو أنشئ مفتاحًا جديدًا.', 502);
    if (response.status === 403) throw fail('المفتاح لا يملك صلاحية الوصول إلى أداة Nox المطلوبة.', 502);
    if (response.status === 402) throw fail('رصيد Nox غير كافٍ لتنفيذ الطلب.', 502);
    if (response.status === 429) throw fail('وصلت إلى حد الطلبات لدى Nox. حاول بعد قليل.', 429);
    const detail = typeof data?.error === 'string' ? data.error : (data?.error?.message || data?.message || '');
    throw fail(`فشلت خدمة Nox (${response.status}): ${String(detail).replace(/[\r\n]+/g, ' ').slice(0, 220)}`, 502);
  }
  return data;
}

async function analyzeImage(image, mime) {
  const bytes = new Uint8Array(await image.arrayBuffer());
  const dataUrl = `data:${mime};base64,${bytesToBase64(bytes)}`;
  const result = await callNox('/api/v1/ai/image-analysis-tool', {
    image: dataUrl,
    prompt: 'حلل الصورة التعليمية بدقة. استخرج النص والعناوين والأمثلة والرسوم والعلاقات الظاهرة. لا تخترع معلومات غير موجودة. أجب بالعربية واذكر أي جزء غير واضح.'
  }, 22000);
  const description = String(result.reply || result.response || '').trim();
  if (!description) throw fail('لم تُرجع خدمة تحليل الصور وصفًا للصورة.', 502);
  return description.slice(0, 13000);
}

async function gemini(prompt, instruction = 'أجب بالعربية بوضوح ودقة.') {
  if (!prompt || prompt.length > MAX_PROMPT_LENGTH) throw fail('نص الطلب فارغ أو أطول من الحد المسموح.', 413);
  const result = await callNox('/api/v1/ai/gemini', { prompt, instruction }, 24000);
  const text = String(result.response || result.reply || result.message || '').trim();
  if (!text) throw fail('لم يُرجع Gemini إجابة قابلة للعرض.', 502);
  return text;
}

function parseModelJson(text) {
  const clean = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(clean); }
  catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { return JSON.parse(clean.slice(start, end + 1)); } catch { /* fall through */ }
    }
    throw fail('أعاد Gemini تقييمًا غير منسق. أعد المحاولة.', 502);
  }
}

async function handleGrade(request) {
  const input = await readJson(request, 80 * 1024);
  const question = String(input.question || '').trim();
  const answer = String(input.answer || '').trim();
  const expected = String(input.expected || '').trim();
  if (!question || !answer || !expected) throw fail('السؤال وإجابة الطالب والإجابة النموذجية مطلوبة.', 400);
  const prompt = `أنت مقيّم تعليمي منصف لطلاب المرحلة الإعدادية. قيّم الإجابة على أساس المعنى العلمي/اللغوي الصحيح، ولا تشترط التطابق الحرفي. اقبل المرادفات والصياغة المختلفة الصحيحة. لا تمنح الدرجة إذا كانت الفكرة الأساسية خاطئة. إذا كانت الإجابة صحيحة جزئيًا فامنح درجة بين 35 و74. إذا كانت صحيحة بالكامل فامنح 75 إلى 100. أعد JSON صالحًا فقط بهذا الشكل: {"verdict":"correct|partially_correct|incorrect|uncertain","score":0,"explanation":"سبب التقييم بلغة بسيطة","model_answer":"إجابة نموذجية واضحة","strength":"نقطة صحيحة في إجابة الطالب","improve":"ما الذي يحتاج إلى تحسين"}.\nالمادة: ${String(input.subject || '')}\nالدرس: ${String(input.lesson || '')}\nنوع السؤال: ${String(input.type || 'كتابي')}\nالسؤال: ${question}\nإجابة الطالب: ${answer}\nالإجابة النموذجية: ${expected}\nملاحظة أو سياق: ${String(input.context || '').slice(0, 4000)}`;
  const text = await gemini(prompt, 'أعد كائن JSON صالحًا فقط، دون Markdown أو نص قبله أو بعده.');
  const grade = parseModelJson(text);
  const score = Math.max(0, Math.min(100, Number(grade.score) || 0));
  const allowed = ['correct', 'partially_correct', 'incorrect', 'uncertain'];
  const verdict = allowed.includes(grade.verdict) ? grade.verdict : (score >= 75 ? 'correct' : score >= 35 ? 'partially_correct' : 'incorrect');
  return json({ data: {
    verdict, score,
    explanation: String(grade.explanation || 'راجع الإجابة النموذجية وحاول مرة أخرى.'),
    model_answer: String(grade.model_answer || expected),
    strength: String(grade.strength || ''),
    improve: String(grade.improve || '')
  }});
}

async function handleChat(request) {
  let message = '';
  let imageDescription = '';
  const contentType = request.headers.get('content-type') || '';
  if (contentType.toLowerCase().startsWith('multipart/form-data')) {
    const parsed = await parseImageForm(request);
    message = parsed.message;
    imageDescription = await analyzeImage(parsed.image, parsed.mime);
  } else {
    const input = await readJson(request, 120 * 1024);
    message = String(input.message || '').trim().slice(0, 5000);
    const history = Array.isArray(input.history) ? input.history.slice(-10) : [];
    if (!message) throw fail('اكتب سؤالك أولًا.', 400);
    const transcript = history.map(item => `${item.role === 'assistant' ? 'سراج' : 'الطالب'}: ${String(item.content || '').slice(0, 2500)}`).join('\n');
    const prompt = `أنت «سراج»، مساعد تعليمي عربي ودود ومختلف عن روبوتات الإجابات الجاهزة. أنت ترافق طالبًا في المرحلة الإعدادية. اشرح بالتدرج، اسأل سؤال متابعة عند الحاجة، استخدم أمثلة قصيرة، ولا تختلق مصادر أو حقائق. لا تطلب بيانات شخصية أو وسائل تواصل خارج المنصة. إن كان السؤال خارج الدراسة أعده بلطف إلى التعلم.\nسياق المحادثة:\n${transcript}\n\nرسالة الطالب الجديدة:\n${message}`;
    const reply = await gemini(prompt, 'أجب بلغة عربية طبيعية ومشجعة، مع تنسيق بسيط عند الحاجة.');
    return json({ reply });
  }

  const prompt = `أنت «سراج»، مساعد تعليمي عربي لطالب في المرحلة الإعدادية. ساعده على فهم الصورة أو السؤال، واشرح الخطوات دون اختراع أي معلومة غير ظاهرة. لا تطلب بيانات شخصية.\nرسالة الطالب: ${message || 'حلّل الصورة واشرح محتواها.'}\nقراءة الصورة عبر Nox:\n${imageDescription}`;
  const reply = await gemini(prompt, 'أجب بالعربية. إذا كانت الصورة غير واضحة فاذكر ذلك. نظّم الشرح في نقاط قصيرة عند الحاجة.');
  return json({ reply, image_description: imageDescription });
}

async function handleAnalyze(request) {
  const parsed = await parseImageForm(request);
  const imageDescription = await analyzeImage(parsed.image, parsed.mime);
  const prompt = `حوّل قراءة هذه الصورة التعليمية إلى شرح منظّم لطالب في المرحلة الإعدادية. استخرج العنوان والفكرة الأساسية والمصطلحات والنقاط المهمة، ثم اكتب 5 أسئلة تدريبية بإجاباتها. لا تضف معلومات لا تدعمها قراءة الصورة.\nطلب الطالب: ${parsed.message}\nقراءة الصورة:\n${imageDescription}\nأعد JSON صالحًا فقط بالحقول: {"title":"","description":"","explanation":"","key_points":[],"terms":[{"term":"","definition":""}],"questions":[{"type":"fill|why|short","question":"","answer":"","explanation":""}]}`;
  const text = await gemini(prompt, 'أعد JSON صالحًا فقط باللغة العربية.');
  return json({ image_description: imageDescription, data: parseModelJson(text) });
}

export async function onRequest({ request }) {
  try {
    const url = new URL(request.url);
    const task = url.searchParams.get('task') || 'chat';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: HEADERS });
    if (task === 'health' && request.method === 'GET') {
      return json({ ok: true, service: 'ta3leem-cloudflare-ai', noxConfigured: Boolean(NOX_API_KEY) });
    }
    if (request.method !== 'POST') return json({ error: 'الطريقة غير مسموحة.' }, 405);
    await verifyStudent(request);
    if (task === 'grade') return await handleGrade(request);
    if (task === 'chat') return await handleChat(request);
    if (task === 'analyze') return await handleAnalyze(request);
    return json({ error: 'مهمة غير معروفة.' }, 404);
  } catch (error) {
    return json({ error: error?.message || 'حدث خطأ غير متوقع في خدمة الذكاء الاصطناعي.' }, Number(error?.statusCode) || 500);
  }
}
