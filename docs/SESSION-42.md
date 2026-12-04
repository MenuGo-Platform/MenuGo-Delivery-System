# الجلسة 42 — ضبط البناء والاختبارات وفحوص جودة الكود

## الهدف

تحويل فحوص المشروع من أوامر شكلية إلى أوامر قابلة للتكرار، وإدخال جميع التطبيقات والحزم والعاملين ضمن مساحة العمل وفحوص TypeScript والبناء والاختبار. لم يتضمن نطاق الجلسة تغيير ميزات MenuGo الوظيفية أو تغيير مخطط قاعدة البيانات.

## 1. توحيد مساحة العمل وإعدادات التشغيل

- تثبيت مدير الحزم في الجذر على `pnpm@9.15.0` كما هو معتمد في المشروع، وتحديد الحد الأدنى المعلن لـ Node.js إلى `20.18.0`.
- إضافة `workers/*` إلى `pnpm-workspace.yaml` حتى لا يبقى عامل الدليفري المباشر خارج إدارة الحزم.
- إضافة تعريف حزمة مستقل لعامل `workers/delivery-api` مع أوامر `dev` و`build` و`deploy` و`typecheck` و`lint`.
- إضافة إعداد TypeScript لحزمة `packages/ui` وتمكين فحصها.
- توحيد أوامر المشروع الأساسية: `lint` و`typecheck` و`build` و`test` و`verify`.

## 2. فحوص مصدرية بدلاً من أوامر Lint الوهمية

- إزالة أوامر `echo` التي كانت تُظهر نجاحاً شكلياً دون فحص.
- إضافة `scripts/source-lint.mjs`، وهو فاحص مصدري يعتمد على TypeScript AST لفحص صياغة ملفات TS/TSX ومنع `debugger` واستدعاءات `eval`/`alert`/`confirm` وبناء `Function` الديناميكي وتعطيل TypeScript عبر `@ts-nocheck`.
- ربط جميع الحزم بمهمة الفحص المصدري.
- هذا الفاحص أساس جودة مصدري وليس بديلاً عن ESLint أو Prettier أو فحص الأنواع الدلالي.

## 3. أوامر البناء والاختبار

أضيفت أو حدّثت الأوامر التالية:

- `pnpm lint`: فحص AST لجميع ملفات TS/TSX.
- `pnpm typecheck`: تشغيل فحص TypeScript التكراري لكل الحزم ومساحات العمل.
- `pnpm build`: بناء واجهات الويب، وتصدير تطبيق Expo، وتنفيذ dry-run build لكل Worker عبر Wrangler.
- `pnpm test`: تشغيل اختبارات العملة واختبارات إعدادات مساحة العمل.
- `pnpm verify`: تسلسل الفحوصات والبناء والاختبارات والتدقيقات الثابتة السابقة.

تم إضافة `scripts/tests/project-config.test.mjs` و` scripts/session-42-audit.mjs` للتحقق من ثبات إعدادات مساحة العمل وأوامرها.

## 4. إصلاح أخطاء TypeScript المؤكدة

- إضافة تحقق صريح من أن خط الطول ليس `null` قبل استخدامه في حدود الإحداثيات في نموذج طلب انضمام المطعم.
- إضافة التحقق نفسه في نموذج تحرير بيانات المطعم في لوحة الإدارة.

هذه إصلاحات حقيقية لعدم يقين قيمة `lng` ولا تعتمد على توفر تعريفات الحزم.

## 5. حدود التنفيذ في بيئة هذه الجلسة

- يحتوي المستودع على اعتماديات معلنة لكنه لا يحتوي على `node_modules` أو `pnpm-lock.yaml`.
- إصدار `pnpm@9.15.0` غير متوفر محلياً، وحاول Corepack تنزيله لكنه لم يتمكن من الوصول إلى `registry.npmjs.org` بسبب فشل DNS/الاتصال.
- لذلك لم يكن من الممكن تثبيت الاعتماديات، أو إنشاء lockfile موثوق، أو تنفيذ TypeScript typecheck الكامل، أو بناء Vite/Expo/Wrangler فعلياً.
- لا يجوز تفسير أخطاء `Cannot find module` الناتجة عن غياب الاعتماديات على أنها أخطاء نوعية مؤكدة في التطبيق. كما أن نجاح تحليل AST لا يثبت نجاح البناء.
- لا يحتوي الأرشيف على أسرار أو ملفات اعتماديات محلية.

## 6. نتائج الفحوص التي أمكن تنفيذها

- فحص AST لـ 40 ملف TS/TSX: ناجح.
- تدقيق إعدادات الجلسة 42: 10/10 متوقع بعد إدراج هذا الملف.
- اختبارات العملة: تتطلب حزمة TypeScript المعلنة؛ شُغلت في بيئة الفحص باستخدام نسخة TypeScript المثبتة مسبقاً على النظام دون تضمينها في الأرشيف.
- اختبارات إعدادات المشروع: تعمل باستخدام Node.js المدمج.
- تدقيقات الجلسات 38–41 والأمان والإشعارات والإعلانات: يجب تشغيلها ضمن أمر `pnpm verify` بعد تثبيت الاعتماديات.

## 7. خطوات الإغلاق المطلوبة على بيئة متصلة

من جذر المستودع:

```bash
corepack enable
corepack prepare pnpm@9.15.0 --activate
pnpm install
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm verify
```

يجب حفظ `pnpm-lock.yaml` الناتج عن `pnpm install` مع المشروع. لا تنشئ lockfile يدوياً ولا تنشر التطبيق حتى تنجح أوامر `typecheck` و`build` و`test` على بيئة متصلة.

## 8. الملفات الرئيسية المضافة أو المعدلة

- `package.json`
- `pnpm-workspace.yaml`
- `packages/ui/package.json`
- `packages/ui/tsconfig.json`
- `workers/delivery-api/package.json`
- `workers/delivery-api/tsconfig.json`
- `services/api/package.json`
- `apps/driver-app/package.json`
- `apps/driver-app/tsconfig.json`
- `scripts/source-lint.mjs`
- `scripts/session-42-audit.mjs`
- `scripts/tests/project-config.test.mjs`
- `apps/restaurant-web/src/App.tsx`
- `apps/admin-web/src/RestaurantManagement.tsx`
