# الجلسة 46 — إنشاء ملف pnpm-lock.yaml والتحقق من ثبات الاعتماديات

## الهدف

إغلاق نقص ملف قفل الاعتماديات في نسخة الجلسة 45، مع عدم إنشاء ملف يدوي أو تخميني. يجب أن ينتج الملف من pnpm 9.15.0 بعد حل manifests الثمانية في مساحة العمل والجذر.

## ما تم إنجازه داخل المستودع

1. تأكيد أن `package.json` يثبت مدير الحزم `pnpm@9.15.0`.
2. التحقق من مساحة العمل: `apps/*` و`services/*` و`packages/*` و`workers/*`.
3. إضافة `scripts/generate-pnpm-lock.mjs` لتشغيل التوليد باستخدام pnpm 9.15.0 بالضبط، ثم فحص الملف وإجراء تحقق `--frozen-lockfile` على مستوى ملف القفل.
4. إضافة `scripts/lockfile-preflight.mjs` لفحص وجود القفل وبنية lockfile v9.0 وجميع importers المتوقعة.
5. إضافة `scripts/lib/lockfile-validation.mjs` لمشاركة التحقق البنيوي بين الأداة والاختبارات.
6. إضافة أوامر `lockfile:generate` و`lockfile:check` إلى root `package.json`، وإدخال فحص القفل ضمن `pnpm verify`.
7. إضافة اختبار Node مستقل للجلسة 46.
8. إضافة GitHub Actions workflow يدوي باسم `Generate pnpm lockfile` يقوم بتوليد الملف على runner متصل، ثم ينفذ `pnpm install --frozen-lockfile` ويرفع الملف كـartifact لتنزيله وإضافته إلى جذر المستودع.

## نتائج الفحوص المحلية لهذه الجلسة

- مجموعة اختبارات Node: 54/54 ناجحة. اختبار العملة استخدم وصلة مؤقتة إلى TypeScript العالمي المثبت في بيئة الفحص؛ أزيلت الوصلة ولم تُضمّن `node_modules`.
- فاحص المصدر: 41 ملف TypeScript/TSX دون أخطاء في الفحوص التي يغطيها.
- تدقيق الأمان: 7/7.
- تدقيق الجلسة 46: 10 فحوص بنيوية ناجحة، مع حالة واحدة BLOCKED لغياب ملف القفل الفعلي.
- تم تحليل ملفات YAML الخاصة بمساري GitHub Actions وملف مساحة العمل دون أخطاء صياغة.
- تم التأكد من أن `pnpm-lock.yaml` غير موجود ولم يوضع ملف شكلي مكانه.

## ما لم يُنجز ولماذا

لم يُنشأ `pnpm-lock.yaml` فعلياً في هذه البيئة. السبب المثبت: `pnpm` غير مثبت، ومحاولة Corepack لتنزيل `pnpm@9.15.0` فشلت برسالة DNS `EAI_AGAIN` عند الوصول إلى `registry.npmjs.org`. كما لا يوجد lockfile سابق أو npm cache محلي يمكن إعادة استخدامه.

عدم إنشاء ملف قفل يدوي قرار مقصود؛ القفل الصحيح يجب أن يتضمن إصدارات وحلولاً دقيقة وبيانات integrity وبيانات dependencies/snapshots. وضع ملف شكلي سيعطي انطباعاً زائفاً بالسلامة وقد يفشل عند `--frozen-lockfile`.

## طريقة إكمال التوليد على جهاز متصل

من جذر المشروع:

```bash
corepack enable
corepack prepare pnpm@9.15.0 --activate
node scripts/generate-pnpm-lock.mjs
pnpm install --frozen-lockfile
pnpm verify
```

## طريقة التوليد عبر GitHub Actions

1. ارفع ملفات نسخة الجلسة 46 إلى مستودع GitHub.
2. افتح تبويب Actions.
3. اختر `Generate pnpm lockfile`.
4. اضغط `Run workflow`.
5. بعد نجاح التشغيل، نزّل artifact باسم `menugo-pnpm-lockfile`.
6. ضع `pnpm-lock.yaml` في جذر المستودع بجانب `package.json` و`pnpm-workspace.yaml`.
7. ارفع الملف إلى GitHub ثم شغّل `MenuGo CI`؛ هذه المرة يجب أن ينجح `pnpm install --frozen-lockfile` قبل فحوص البناء.

## حالة الجلسة

**تهيئة التوليد والفحص الآلي مكتملة. إنشاء ملف القفل الفعلي ما زال محجوباً باتصال سجل الحزم. لا تعتبر الجلسة 46 مغلقة ولا تعتبر النسخة معتمدة حتى يُضاف ملف القفل الحقيقي وتنجح عملية التثبيت المجمد والبناء.**
