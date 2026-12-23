# إشعارات البرمجيات الخارجية

## 1. OpenCode (MIT License)

أجزاء من منطق أداة التعديل (مطابقة النص بدرجات: حرفي، تطبيع الرموز، تجاهل المسافات آخر الأسطر، و«أقرب الأسطر» عند الفشل) وصيغة قائمة المهام بحالاتها في `www/index.html` (`ocNorm`، `ocFind`، `ocFindLines`، `ocMissHint`، `ocEdit`، وأداة `todo`) و`banee-cli/lib/harness.js` منقولة ومكيّفة من مشروع OpenCode:

- المصدر: https://github.com/anomalyco/opencode (سابقاً `sst/opencode`)
- الرخصة: MIT

```
MIT License

Copyright (c) 2025 opencode

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 2. jsonrepair (ISC License)

فكرة خوارزمية إصلاح JSON التالف أو المقطوع من النماذج الضعيفة (`jsonRepair` في `www/index.html` و`banee-cli/lib/harness.js`) مستلهمة ومكيّفة من مكتبة `jsonrepair`:

- المصدر: https://github.com/josdejong/jsonrepair
- الرخصة: ISC

```
Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

## 3. Agent Skills Specification (`SKILL.md`)

نظام المهارات ذي التحميل التدريجي (المستوى ١: البيانات الوصفية، المستوى ٢: التعليمات عند الحاجة) في `www/index.html` و`banee-cli/lib/skills.js` يطبّق المواصفة المفتوحة لـ Agent Skills:

- المصدر: https://github.com/agentskills/agentskills (https://agentskills.io/specification)

## 4. Agent8088 — أنماط حارس النماذج الضعيفة (MIT License)

أنماط تعزيز الموثوقية للنماذج الصغيرة/الضعيفة (تطبيع أسماء الأدوات والمعاملات، كاشف التكرار والدورات المفرغة `A→B→A→B`، ضغط السياق بحقائق الرصد، القص الذكي ٣٠٪/٧٠٪، بوابة التحقق الإلزامية قبل `done`، وحكم التحقق بـ ٤ مستويات: مُتحقَّق / تحقّق جزئي / غير مُتحقَّق / بلا تعديل) في `www/index.html` و`banee-cli/lib/harness.js` مستلهمة من أبحاث وتصميم مشروع Agent8088:

- المصدر: https://github.com/palindrome-rl/AGENT8088
- الرخصة: MIT

## 5. Aider — فصل المخطط عن المنفّذ (`--weak-model`)

فكرة فصل النموذج الرئيسي للتخطيط والمهام الصعبة عن نموذج سريع/ضعيف للوكلاء الفرعيين (`--weak-model` / `/weak-model` في `banee-cli`) مستلهمة من معمارية Architect/Editor في Aider:

- المصدر: https://github.com/Aider-AI/aider
- الرخصة: Apache-2.0

## @modelcontextprotocol/sdk 1.32.3 — MIT
Copyright (c) 2024 Anthropic, PBC. https://github.com/modelcontextprotocol/typescript-sdk
حزمة العميل مضمّنة في `www/vendor/mcp-sdk.js` (أُعيد بناؤها بـ `tools/vendor.sh`)، وتشمل اعتمادياتها المرخّصة بـ MIT
(ajv، zod، pkce-challenge، eventsource-parser وغيرها؛ نصوص تراخيصها في نهاية الملف).
