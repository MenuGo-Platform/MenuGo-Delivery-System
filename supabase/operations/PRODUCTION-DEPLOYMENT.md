# دليل تجهيز ونشر MenuGo للإنتاج

هذا الدليل يحدد ترتيب نشر النسخة بعد إغلاق جلسات التطوير. لا توجد في المستودع حالياً بيانات مشروع Supabase أو نطاقات الإنتاج أو أسرار Cloudflare أو بيانات مزودي الرسائل؛ لذلك لا تنفذ الأوامر قبل استبدال القيم التجريبية بالقيم الحقيقية، ولا تشغّل خطوات قاعدة الإنتاج قبل مراجعة النسخة الاحتياطية.

## تطبيق السائقين — Expo SDK 58

- تم ضبط تعريفات تطبيق السائقين على Expo SDK 58 وReact Native 0.88.1 وReact 19.3.0.
- يتم ضبط Android `targetSdkVersion` صراحة إلى 36 و`compileSdkVersion` إلى 37 من خلال `expo-build-properties`. لا تعتمد على قيمة API قديمة من SDK 52.
- ملف EAS المعتمد للتطبيق موجود في `apps/driver-app/eas.json`. يجب أن يكون `EXPO_PUBLIC_EAS_PROJECT_ID` متاحاً عند تقييم `app.config.js` وربط التطبيق بمشروع EAS الحقيقي.
- يجب إنشاء Development Build؛ Expo Go لا يكفي لاختبار Push عن بعد أو تتبع الموقع بالخلفية على Android.
- لا تعتمد تتبع الموقع بالخلفية من قراءة الكود وحدها؛ اختبره على أجهزة Android وiOS، وضمن مهمة توصيل نشطة، وتأكد من توقفه عند انتهائها.
- حد المنصة المهم: حسب وثائق Expo Location SDK 58، يتوقف تتبع الموقع الخلفي إذا أنهى المستخدم التطبيق. على Android لا يعاد تشغيله تلقائياً عند وصول حدث موقع بعد إنهاء التطبيق، كما تختلف طريقة تعامل بعض الشركات المصنّعة مع إزالة التطبيق من قائمة التطبيقات الحديثة. لا تعد السائق بتتبع مستمر بعد Force Stop/الإغلاق القسري؛ اختبر ذلك على أجهزة السوق المستهدفة وأظهر حالة التتبع بوضوح.
- قبل اعتماد الترقية، شغّل `pnpm --filter @delivery/driver-app exec expo install --check`، ثم من `apps/driver-app` نفّذ `pnpm dlx expo-doctor`، ثم ابنِ Preview على EAS واختبره.


## 1. بوابة ما قبل النشر

من جذر المستودع:

```bash
node --version
corepack enable
corepack prepare pnpm@9.15.0 --activate
pnpm --version
```

يجب أن تكون نسخة Node.js 22.16.0 (أو إصدار 22.x متوافق) وpnpm 9.15.0. أنشئ ملف القفل مرة واحدة بعد توفر اتصال بمستودع الحزم، وراجعه ثم ضعه في Git:

```bash
pnpm install
```

يجب أن يظهر `pnpm-lock.yaml` في جذر المستودع. لا تحذف الملف ولا تستخدم `--no-frozen-lockfile` في CI أو على إصدار الإنتاج. بعد ذلك:

```bash
pnpm install --frozen-lockfile
pnpm verify
```

يجب أن تنتهي أوامر lint وTypeScript والبناء والاختبارات وتدقيقات الجلسات دون أخطاء. سيرفض GitHub Actions متابعة التثبيت إذا كان ملف القفل غير موجود.

## 2. إعداد متغيرات تطبيقات الويب والهاتف

لكل تطبيق ملفه الخاص، لأن Vite وExpo يقرآن متغيرات البيئة الخاصة بعملية البناء:

- `apps/customer-web/.env.production` انسخ بنيته من `.env.example`، ويحتاج `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY` و`VITE_RESTAURANT_DELIVERY_API_URL` و`VITE_DIRECT_DELIVERY_API_URL`. أضف `VITE_WEB_PUSH_PUBLIC_KEY` عند تفعيل Browser Push.
- `apps/restaurant-web/.env.production` يحتاج `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY`.
- `apps/admin-web/.env.production` يحتاج متغيري Supabase و`VITE_CUSTOMER_APP_URL` لإنتاج روابط QR الصحيحة.
- تطبيق السائقين يستخدم متغيرات EAS `EXPO_PUBLIC_SUPABASE_URL` و`EXPO_PUBLIC_SUPABASE_ANON_KEY` و`EXPO_PUBLIC_EAS_PROJECT_ID` ضمن بيئة `production` في Expo.

افحص كل ملف دون طباعة قيمه:

```bash
node scripts/production-preflight.mjs --target customer-web --file apps/customer-web/.env.production
node scripts/production-preflight.mjs --target restaurant-web --file apps/restaurant-web/.env.production
node scripts/production-preflight.mjs --target admin-web --file apps/admin-web/.env.production
node scripts/production-preflight.mjs --target driver-app --file apps/driver-app/.env.production
```

كل متغير يبدأ بـ `VITE_` أو `EXPO_PUBLIC_` يصبح متاحاً ضمن حزمة العميل؛ لا تضع فيه مفتاح Service Role أو كلمة مرور أو token خاص أو مفتاح VAPID الخاص. المفتاح العام لـ Supabase ومفتاح VAPID العام ليسا بديلاً عن سياسات RLS أو حماية الخادم.

## 3. قاعدة البيانات — اختبر أولاً ثم الإنتاج

1. أنشئ مشروع Supabase مستقلاً للاختبار، وآخر للإنتاج. لا تستخدم مشروع الإنتاج لاختبارات إعادة الضبط أو البيانات التجريبية.
2. خذ نسخة PostgreSQL وملفات Storage والإعدادات وفق `BACKUP-RESTORE.md`، ونفّذ تجربة استعادة على مشروع منفصل.
3. على بيئة التطوير المحلية الفارغة، شغّل `supabase start` ثم `supabase db reset` للتحقق من أن جميع ملفات Migration يمكن تطبيقها من البداية.
4. افحص قوائم الترحيل وملفات التشخيص وقوائم التحقق الخاصة بالجلسات، خاصة الجلسات 34 و36 و40 و43.
5. اربط CLI بمشروع الاختبار أولاً:

```bash
supabase link --project-ref <STAGING_PROJECT_REF>
supabase migration list
supabase db push --dry-run
```

راجع كل Migration في المعاينة، ثم طبّقها على Staging:

```bash
supabase db push
supabase migration list
```

أكمل قوائم اختبار RLS والأدوار والطلب والتحصيل والتسويات والتخزين والإشعارات. لا تعتمد على نجاح `db push` وحده كدليل على صحة سياسات الصلاحيات أو البيانات.

6. كرر الإجراء على الإنتاج بعد الموافقة المكتوبة، ونسخة احتياطية حديثة، واجتياز اختبارات Staging. لا تشغّل `supabase db reset` على الإنتاج مطلقاً.

مرجع Supabase الرسمي لأمر `db push` وخيار `--dry-run`: https://supabase.com/docs/reference/cli/supabase-db-push

## 4. إعداد Cloudflare Workers

يوجد عاملان مستقلان، ويجب أن يظل عنواناهما منفصلين في متغيرات موقع العملاء:

- `services/api/wrangler.toml` — `delivery-management-api` — أجرة توصيل المطاعم، توزيع طلبات المطاعم، الإشعارات والحملات.
- `workers/delivery-api/wrangler.toml` — `delivery-direct-quote` — أجرة الدليفري المباشر وتوزيعه.

قبل النشر، استبدل القيم التجريبية في `CORS_ORIGIN` و`ROUTING_BASE_URL` بعناوين HTTPS الحقيقية. لا تضع `*` في CORS. يجب أن تكون قيمة CORS قائمة Origins دقيقة بلا مسارات أو wildcards.

قوالب التطوير المحلي:

- `services/api/.dev.vars.example` انسخه إلى `services/api/.dev.vars`.
- `workers/delivery-api/.dev.vars.example` انسخه إلى `workers/delivery-api/.dev.vars`.

املأ الأسرار محلياً فقط، أو أضفها من Cloudflare Dashboard تحت نوع Secret. لا ترفع ملفات `.dev.vars` ولا تضع الأسرار في Git. يجب أن يحتوي العامل الرئيسي على الأقل على `SUPABASE_URL` و`SUPABASE_ANON_KEY` و`SUPABASE_SERVICE_ROLE_KEY` و`DISPATCH_SECRET` و`NOTIFICATION_WORKER_SECRET`. ويحتاج العامل المباشر إلى متغيرات Supabase الثلاثة. يتطلب كلاهما `ROUTING_BASE_URL`، و`ROUTING_API_KEY` إذا كان مزود المسارات يحتاج مصادقة.

تحقق من متغيرات ملفات الأسرار المحلية (لا يثبت هذا وجود أسرار Remote في Cloudflare):

```bash
# إذا فعّلت Browser Push، أضف --compare-file لملف العملاء للتأكد من تطابق مفتاح VAPID العام.
node scripts/production-preflight.mjs --target api-worker --file services/api/.dev.vars --compare-file apps/customer-web/.env.production
# إذا تركت Browser Push معطلاً بالكامل، يمكن حذف --compare-file.
node scripts/production-preflight.mjs --target direct-worker --file workers/delivery-api/.dev.vars
```

بعد ضبط القيم والأسرار، انشر العاملين من جذر المستودع:

```bash
pnpm --filter @delivery/api exec wrangler deploy
pnpm --filter @delivery/api exec wrangler deploy --config ../../workers/delivery-api/wrangler.toml
```

تحقق من `GET /health` لكل عامل، ثم نفّذ طلب عرض سعر مصادقاً عليه لكل نوع توصيل، واختبر Cron وسجلاته. فحص الصحة وحده لا يثبت نجاح RPC أو خدمة الطرق أو التوزيع.

ملاحظة: `wrangler secret put` ينشر نسخة جديدة للعامل عند تحديث السر؛ نسّق تدوير الأسرار مع نافذة الإصدار، ثم نفّذ اختبار smoke بعد التغيير. مرجع: https://developers.cloudflare.com/workers/configuration/secrets/

## 5. قنوات الإشعارات الخارجية

لا تفعّل القناة قبل إضافة بيانات مزود حقيقية وإتمام اختبار ذاتي من لوحة الإدارة:

- Twilio: `TWILIO_ACCOUNT_SID` و`TWILIO_AUTH_TOKEN` و`TWILIO_FROM`.
- SendGrid: `SENDGRID_API_KEY` و`EMAIL_FROM`.
- WhatsApp Cloud API: معرّف رقم الهاتف والرمز والقالب المعتمد وإصدار Graph API.
- Browser Push: زوج VAPID صحيح؛ المفتاح العام في موقع العملاء، والخاص وسطر Subject في سر Worker فقط.
- Expo Push: إعداد بيانات مشروع EAS وبيانات الاعتماد المطلوبة في مشروع Expo.

اترك التكامل غير مكتمل أو معطلاً إذا لم تتوفر جميع بيانات المجموعة أو اعتماد المزود. لا تستخدم بيانات اختبار على مستخدمين حقيقيين.

## 6. بناء تطبيقات الويب والهاتف

بعد تثبيت المتغيرات والتحقق منها:

```bash
pnpm --filter @delivery/customer-web build
pnpm --filter @delivery/restaurant-web build
pnpm --filter @delivery/admin-web build
pnpm --filter @delivery/driver-app build
```

ينشئ Vite مخرجات `dist` في تطبيقات الويب، ويصدر Expo تطبيق السائقين عبر `expo export`. هذه الخطوات لا تنشر الملفات إلى النطاق ولا تنشئ تلقائياً حزم المتاجر.

تطبيق السائقين لديه ملفات EAS في `eas.json`:

```bash
eas build --profile preview --platform all
eas build --profile production --platform all
```

قبل البناء السحابي، اربط المشروع بحساب EAS واضبط `EXPO_PUBLIC_*` ضمن بيئة `preview` أو `production` في Expo. ملفات `.env` المحلية المستبعدة من Git لا تنتقل تلقائياً إلى EAS Build. راجع إعدادات البيئة في لوحة Expo. مرجع: https://docs.expo.dev/eas/environment-variables/usage/

## 7. DNS وHTTPS وCORS

- اربط النطاقات التي اخترتها لكل تطبيق مع مزود الاستضافة الفعلي.
- لا تعتمد على نطاقات `.example` الموجودة في ملفات Wrangler؛ هي قيم توضيحية فقط.
- فعّل HTTPS وتأكد أن روابط Supabase وWorkers ومزود الخرائط كلها HTTPS.
- انسخ Origin الحقيقي لكل واجهة تستدعي Worker إلى قائمة CORS المناسبة.
- أضف رابط موقع العملاء إلى إعداد QR العام وروابط المطاعم في لوحة الإدارة قبل طباعة أي QR.
- اضبط Supabase Auth Site URL وRedirect URLs لتطابق النطاقات الحقيقية، لا عناوين localhost.

## 8. اختبار القبول بعد النشر

نفّذ على Staging أولاً، ثم Smoke Tests محدودة على الإنتاج:

- تسجيل الدخول والخروج واستعادة الجلسة لكل دور.
- عميل ينشئ طلباً من مطعم، والمطعم يقبله ويجهزه، والسائق يستلمه ويسلمه.
- طلب دليفري مباشر مستقل من طلب السعر حتى التسليم.
- مطابقة المبالغ النقدية والعمولات وأرصدة المطعم والسائق بعد الطلب التجريبي.
- رفض حساب غير مخول الوصول إلى طلب أو سجل مالي لا يخصه.
- التحقق من تنبيهات الطلب وPush فقط للأجهزة التي وافقت على الاشتراك.
- عمل QR للموقع العام وQR المطعم على النطاق الصحيح.
- التحقق من مؤشرات الصحة وسجلات الأخطاء ومهام Cron.
- اختبار النسخ الاحتياطي والاستعادة على مشروع منفصل.

## 9. التراجع وخطة الطوارئ

- احتفظ بآخر إصدار معروف أنه يعمل من ملفات الويب ونسخ Worker السابقة.
- عند خلل واجهة أو Worker، أعد نشر الإصدار السابق بعد تقييم أثر البيانات.
- لا تحاول عكس Migration يدوياً على الإنتاج ولا تحذف حركات مالية. الإصلاحات البنيوية تكون عادة عبر Migration تصحيحية جديدة؛ استعادة قاعدة البيانات قرار طوارئ منفصل يستلزم حساب أثر المعاملات التي حدثت بعد النسخة.
- وثّق وقت الحادث، الإصدار، الشخص المنفذ، قرار الاستعادة، ونتيجة اختبار القبول بعد التراجع.

## الحالة الحالية للمستودع

هذا الدليل يجهز خطوات النشر ولا يعني أن النشر تم. يلزم قبل الإنتاج إنشاء `pnpm-lock.yaml`، نجاح CI والبناء الكامل، تحديد النطاقات والحسابات، تطبيق جميع Migrations على Staging ثم Production، وضبط أسرار Cloudflare وEAS ومزودي الخدمات، وتجربة نسخة احتياطية واستعادة فعلية.
