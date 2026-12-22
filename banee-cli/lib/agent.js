// وكيل التعديل: يعمل داخل مشروع موجود، يقرأ ويعدّل وينفّذ أوامر، يفحص عمله، ويستخدم مهارات ووكلاء فرعيين وحارس نماذج
const fs = require('fs'), path = require('path');
const { execSync } = require('child_process');
const { ocEdit, trimObs, compactContents, createLoopGuard, computeVerdict } = require('./harness');
const { discoverSkills, discoverPlugins, checkWithPlugins, skillsPromptSection } = require('./skills');

// التعليمات العامة (instructions.md) + تعليمات المشروع (BANEE.md) + فهرس المهارات والإضافات
function systemPrompt(root, opts = {}) {
  let t = fs.readFileSync(path.join(__dirname, 'instructions.md'), 'utf8');
  for (const name of ['BANEE.md', 'banee.md']) {
    const f = path.join(root, name);
    if (fs.existsSync(f)) { t += '\n\n# تعليمات هذا المشروع (من ' + name + '، لها الأولوية على العامة)\n\n' + fs.readFileSync(f, 'utf8').slice(0, 20000); break; }
  }
  const skills = opts.skills || discoverSkills(root);
  const plugins = opts.plugins || discoverPlugins(root);
  t += skillsPromptSection(skills, plugins, opts.loadedSkills || []);
  try {
    const items = fs.readdirSync(root, { withFileTypes: true }).filter((d) => !SKIP.includes(d.name) && !d.name.startsWith('.')).slice(0, 60)
      .map((d) => d.isDirectory() ? d.name + '/' : d.name);
    t += '\n\n# المشروع الحالي\n\nأنت تعمل داخل المجلد «' + path.basename(root) + '». هذا هو المشروع الذي يقصده المطوّر بـ«هذا البوت/التطبيق/المشروع».\nمحتوى المجلد: ' + (items.join('، ') || '(فارغ)');
  } catch (e) {}
  return t;
}

const TTY = process.stdout.isTTY && !process.env.NO_COLOR;
const C = (code) => (t) => TTY ? '\x1b[' + code + 'm' + t + '\x1b[0m' : t;
const dim = C('2'), red = C('31'), green = C('32'), yellow = C('33'), cyan = C('36'), bold = C('1');

const S = (props, req) => ({ type: 'object', properties: props, required: req });
const str = { type: 'string' }, int = { type: 'integer' }, bool = { type: 'boolean' };
const tools = [{ functionDeclarations: [
  { name: 'list_dir', description: 'عرض محتوى مجلد', parameters: S({ path: str }, ['path']) },
  { name: 'read_file', description: 'قراءة ملف، مع أسطر من/إلى اختيارياً', parameters: S({ path: str, from: int, to: int }, ['path']) },
  { name: 'search', description: 'بحث عن نص أو regex في ملفات المشروع، يعيد الملف ورقم السطر', parameters: S({ pattern: str, path: str }, ['pattern']) },
  { name: 'write_file', description: 'إنشاء ملف جديد أو استبدال ملف صغير كاملاً', parameters: S({ path: str, content: str }, ['path', 'content']) },
  { name: 'edit_file', description: 'استبدال نص محدد داخل ملف (مطابقة ذكية بدرجات OpenCode مع أقرب الأسطر عند الفشل)', parameters: S({ path: str, old_text: str, new_text: str, all: bool }, ['path', 'old_text', 'new_text']) },
  { name: 'check_js', description: 'فحص أخطاء الصياغة في ملف .js أو في سكربتات ملف .html', parameters: S({ path: str }, ['path']) },
  { name: 'run_command', description: 'تنفيذ أمر shell داخل المشروع', parameters: S({ command: str }, ['command']) },
  { name: 'load_skill', description: 'تحميل تعليمات مهارة SKILL.md كاملة بالاسم (المستوى ٢ — عند الحاجة فقط)', parameters: S({ name: str }, ['name']) },
  { name: 'delegate', description: 'تفويض مهمة بحث أو تخطيط أو مراجعة لوكيل فرعي بسياق نظيف (explorer | architect | reviewer)', parameters: S({ agent: { type: 'string', enum: ['explorer', 'architect', 'reviewer'] }, task: str }, ['agent', 'task']) },
  { name: 'todo', description: 'قائمة مهام للعمل متعدد الخطوات (٣ خطوات أو أكثر): أرسل القائمة كاملة في كل مرة مع حالة كل بند. بند واحد فقط in_progress في كل وقت.', parameters: S({ items: { type: 'array', items: S({ text: str, status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } }, ['text', 'status']) } }, ['items']) },
  { name: 'done', description: 'إنهاء المهمة مع ملخص صادق', parameters: S({ summary: str }, ['summary']) },
] }];

const SUB_TOOLS = [{ functionDeclarations: [
  { name: 'list_dir', description: 'عرض محتوى مجلد', parameters: S({ path: str }, ['path']) },
  { name: 'read_file', description: 'قراءة ملف', parameters: S({ path: str, from: int, to: int }, ['path']) },
  { name: 'search', description: 'بحث عن نص أو regex في الملفات', parameters: S({ pattern: str, path: str }, ['pattern']) },
  { name: 'check_js', description: 'فحص صياغة JS/HTML', parameters: S({ path: str }, ['path']) },
  { name: 'done', description: 'إرجاع التقرير المختصر والدقيق للوكيل الرئيسي', parameters: S({ summary: str }, ['summary']) },
] }];

const SKIP = ['node_modules', '.git', 'android', 'ios', 'dist', 'vendor'];
const DANGER = /\b(rm|sudo|git\s+push|git\s+reset|git\s+checkout|mkfs|dd|chmod|chown|curl|wget|npm\s+publish)\b|>\s*\//;

function walk(dir, out = []) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.includes(d.name) || d.name.startsWith('.')) continue;
    const f = path.join(dir, d.name);
    if (d.isDirectory()) walk(f, out); else if (fs.statSync(f).size < 3e6) out.push(f);
  }
  return out;
}

function checkJs(file) {
  const vm = require('vm');
  const src = fs.readFileSync(file, 'utf8');
  const blocks = file.endsWith('.html')
    ? [...src.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/type=["']?(module|application\/json|text\/template)/i.test(m[1])).map((m) => ({ code: m[2], line: src.slice(0, m.index).split('\n').length }))
    : [{ code: src, line: 1 }];
  const errs = [];
  for (const b of blocks) {
    try { new vm.Script(b.code); } catch (e) {
      const ln = (String(e.stack).match(/evalmachine\.<anonymous>:(\d+)/) || [])[1];
      errs.push(e.message + (ln ? ' — السطر ' + (b.line + +ln - 1) : ''));
    }
  }
  return errs.length ? 'أخطاء:\n' + errs.join('\n') : 'سليم ✓ (' + blocks.length + ' سكربت)';
}

function createSession({ key, model, weakModel, root, ask, log, maxSteps = 40 }) {
  const safe = (p) => { const f = path.resolve(root, p || '.'); if (f !== root && !f.startsWith(root + path.sep)) throw new Error('مسار خارج المشروع'); return f; };
  const rel = (f) => path.relative(root, f);

  let skills = discoverSkills(root);
  let plugins = discoverPlugins(root);
  let loadedSkills = [];
  let editedFiles = new Set();
  let checkedFiles = new Set();
  let checksPassed = 0, checksFailed = 0;

  async function callApi(useModel, sysText, conv, toolDecls) {
    const BILLING_MSG = 'هذا المفتاح على الخطة المجانية. بانِي CLI يعمل فقط بمفتاح مفعّل عليه الفوترة. فعّلها من Google AI Studio ← Billing، أو استخدم /key بمفتاح آخر.';
    for (let tries = 0; ; ) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${useModel}:generateContent?key=${key}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: sysText }] }, contents: conv, tools: toolDecls }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      const msg = (data.error && data.error.message) || String(res.status);
      if (res.status === 429 && /free_tier|free tier/i.test(msg)) throw new Error(BILLING_MSG);
      if ((res.status === 429 || res.status >= 500) && tries < 3) {
        tries++;
        const sec = Math.min(60, +((msg.match(/retry in ([\d.]+)s/i) || [])[1] || 10 * tries));
        log(dim('  ⏳ Gemini مشغول، إعادة المحاولة بعد ' + Math.ceil(sec) + ' ثانية...'));
        await new Promise((r) => setTimeout(r, Math.ceil(sec) * 1000)); continue;
      }
      throw new Error('Gemini: ' + msg.split('\n')[0]);
    }
  }

  async function runSubagent(agentKind, task) {
    const labels = { explorer: 'باحث كود', architect: 'مخطط معماري', reviewer: 'مراجع مستقل' };
    const prompts = {
      explorer: 'أنت وكيل فرعي باحث (قراءة فقط). حدّد الملفات والأسطر الدقيقة وأعد ملخصاً مضغوطاً جداً في done.',
      architect: 'أنت وكيل فرعي مخطط (قراءة فقط). افحص البنية واقترح خطة تعديل مرقمة ودقيقة (ملف، تغيير، فحص) في done.',
      reviewer: 'أنت وكيل فرعي مراجع مستقل (قراءة فقط + check_js). افحص التعديلات وأبلغ عن أي خطأ أو نقص مع رقم السطر في done.',
    };
    const subModel = agentKind === 'architect' ? curModel : (curWeakModel || curModel);
    const subSys = `أنت «${labels[agentKind] || agentKind}» تعمل داخل مشروع «${path.basename(root)}».\n${prompts[agentKind] || prompts.explorer}\nممنوع التعديل أو تنفيذ أوامر shell.`;
    let subConv = [{ role: 'user', parts: [{ text: task }] }];
    const subGuard = createLoopGuard();
    log('  ' + cyan('↳') + ' وكيل فرعي ' + bold(labels[agentKind] || agentKind) + dim(' (' + subModel + ')'));
    for (let st = 1; st <= 8; st++) {
      const data = await callApi(subModel, subSys, compactContents(subConv, 6), SUB_TOOLS);
      const reply = data.candidates?.[0]?.content;
      if (!reply || !reply.parts) break;
      subConv.push(reply);
      const calls = reply.parts.filter((x) => x.functionCall);
      if (!calls.length) return reply.parts.filter((x) => x.text && !x.thought).map((x) => x.text).join('\n') || 'انتهى';
      const results = [];
      for (const { functionCall: fc } of calls) {
        if (fc.name === 'done') return '[تقرير ' + (labels[agentKind] || agentKind) + ' — complete]\n' + String(fc.args?.summary || '');
        if (!['list_dir', 'read_file', 'search', 'check_js'].includes(fc.name)) {
          results.push({ functionResponse: { name: fc.name, response: { result: 'غير مسموح للوكيل الفرعي' } } });
          continue;
        }
        const sig = subGuard.sigOf(fc.name, fc.args);
        const blocked = subGuard.check(fc.name, sig);
        const out = blocked || await tool(fc.name, fc.args || {}, true);
        const note = blocked ? '' : subGuard.record(fc.name, sig, out);
        results.push({ functionResponse: { name: fc.name, response: { result: trimObs(out + note, 3500) } } });
      }
      subConv.push({ role: 'user', parts: results });
    }
    return '[تقرير ' + (labels[agentKind] || agentKind) + ' — incomplete] انتهت خطوات الوكيل الفرعي.';
  }

  async function tool(name, a, quiet = false) {
    try {
      switch (name) {
        case 'todo': {
          const ic = { pending: '☐', in_progress: yellow('◐'), completed: green('☑') };
          log('');
          for (const it of a.items || []) log('  ' + (ic[it.status] || '☐') + ' ' + (it.status === 'completed' ? dim(it.text) : it.status === 'in_progress' ? bold(it.text) : it.text));
          log('');
          return 'تم تحديث القائمة';
        }
        case 'load_skill': {
          const want = String(a.name || '').trim().toLowerCase();
          skills = discoverSkills(root);
          const sk = skills.find((s) => s.name.toLowerCase() === want);
          if (!sk) return 'لا توجد مهارة بهذا الاسم. المتاح: ' + (skills.map((s) => s.name).join('، ') || '(لا توجد مهارات مثبتة)');
          if (!loadedSkills.includes(sk.name)) loadedSkills.push(sk.name);
          log('  ' + cyan('●') + ' حمّل مهارة ' + bold(sk.name));
          return `تم تحميل مهارة ${sk.name}:\n${sk.body}`;
        }
        case 'delegate': {
          return await runSubagent(a.agent || 'explorer', String(a.task || ''));
        }
        case 'list_dir':
          if (!quiet) log(dim('  ● عرض ' + (a.path || '.')));
          return fs.readdirSync(safe(a.path), { withFileTypes: true }).filter((d) => !SKIP.includes(d.name))
            .map((d) => d.isDirectory() ? d.name + '/' : d.name + ' (' + fs.statSync(path.join(safe(a.path), d.name)).size + 'b)').join('\n');
        case 'read_file': {
          if (!quiet) log(dim('  ● قرأ ' + a.path + (a.from || a.to ? ' (' + (a.from || 1) + '–' + (a.to || '') + ')' : '')));
          const lines = fs.readFileSync(safe(a.path), 'utf8').split('\n');
          const from = Math.max(1, a.from || 1), to = Math.min(lines.length, a.to || from + 599);
          return lines.slice(from - 1, to).map((l, i) => (from + i) + '\t' + l.slice(0, 2000)).join('\n') + (to < lines.length ? `\n...[الملف ${lines.length} سطراً، اقرأ from=${to + 1}]` : '');
        }
        case 'search': {
          const re = new RegExp(a.pattern, 'i'), hits = [];
          for (const f of walk(safe(a.path || '.'))) {
            fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (hits.length < 80 && re.test(l)) hits.push(rel(f) + ':' + (i + 1) + ': ' + l.trim().slice(0, 200)); });
          }
          if (!quiet) log(dim('  ● بحث «' + a.pattern + '» — ' + hits.length + ' نتيجة'));
          return hits.join('\n') || 'لا نتائج';
        }
        case 'write_file': {
          const chk = checkWithPlugins(a.content, plugins);
          if (chk.errs.length) return 'خطأ: رُفض بواسطة الإضافة: ' + chk.errs.join(' | ');
          fs.mkdirSync(path.dirname(safe(a.path)), { recursive: true });
          const existed = fs.existsSync(safe(a.path));
          fs.writeFileSync(safe(a.path), a.content);
          editedFiles.add(a.path); checkedFiles.delete(a.path);
          log('  ' + cyan('●') + ' ' + (existed ? 'استبدل ' : 'أنشأ ') + bold(a.path) + dim(' (' + a.content.split('\n').length + ' سطراً)'));
          return 'تم' + (chk.warns.length ? '\nتحذيرات: ' + chk.warns.join(' | ') : '');
        }
        case 'edit_file': {
          const f = safe(a.path), t = fs.readFileSync(f, 'utf8');
          const res = ocEdit(t, a.old_text, a.new_text, !!a.all);
          if (res.err) return 'خطأ: ' + res.err;
          const chk = checkWithPlugins(res.content, plugins);
          if (chk.errs.length) return 'خطأ: رُفض بواسطة الإضافة: ' + chk.errs.join(' | ');
          fs.writeFileSync(f, res.content);
          editedFiles.add(a.path); checkedFiles.delete(a.path);
          const o = a.old_text.split('\n'), nw = a.new_text.split('\n');
          log('  ' + cyan('●') + ' عدّل ' + bold(a.path) + dim(' (سطر ' + res.line + ', ' + red('-' + o.length) + ' ' + green('+' + nw.length) + ')'));
          const show = (arr, sign, col) => { arr.slice(0, 8).forEach((l) => log('    ' + col(sign + ' ' + l.slice(0, 140)))); if (arr.length > 8) log(dim('    … ' + (arr.length - 8) + ' سطراً أخرى')); };
          show(o, '-', red); show(nw, '+', green);
          return 'تم' + (chk.warns.length ? '\nتحذيرات: ' + chk.warns.join(' | ') : '');
        }
        case 'check_js': {
          const r = checkJs(safe(a.path));
          const ok = r.startsWith('سليم');
          if (ok) { checksPassed++; checkedFiles.add(a.path); } else checksFailed++;
          if (!quiet) log('  ' + (ok ? green('✓') : red('✗')) + ' فحص ' + a.path + (ok ? '' : '\n    ' + red(r.split('\n').slice(1, 4).join('\n    '))));
          return r;
        }
        case 'run_command': {
          log('  ' + cyan('●') + ' ' + bold('$ ' + a.command));
          if (DANGER.test(a.command) && (await ask('  ⚠️  أمر حساس، تنفيذ؟ (y/n) ')).toLowerCase() !== 'y') return 'رفض المستخدم تنفيذ الأمر';
          const out = execSync(a.command, { cwd: root, encoding: 'utf8', timeout: 300000, stdio: 'pipe' });
          const tail = out.trim().split('\n').slice(-4); if (out.trim()) tail.forEach((l) => log(dim('    ' + l.slice(0, 140))));
          return trimObs(out || '(بدون مخرجات)', 6000);
        }
      }
      return 'أداة غير معروفة';
    } catch (e) {
      const msg = (((e.stdout || '') + (e.stderr || '')) || e.message);
      log('    ' + red(msg.trim().split('\n').slice(-3).join('\n    ').slice(0, 400)));
      return 'خطأ: ' + trimObs(msg, 6000);
    }
  }

  let contents = [];
  let curModel = model;
  let curWeakModel = weakModel || null;

  async function send(text) {
    const mark = contents.length;
    editedFiles = new Set(); checkedFiles = new Set(); checksPassed = 0; checksFailed = 0;
    const guard = createLoopGuard();
    let gateBounces = 0;
    contents.push({ role: 'user', parts: [{ text }] });
    try {
      for (let step = 1; step <= maxSteps; step++) {
        skills = discoverSkills(root);
        plugins = discoverPlugins(root);
        const sysText = systemPrompt(root, { skills, plugins, loadedSkills }) +
          (step >= Math.floor(maxSteps * 0.9) ? '\n\n⚠ [تنبيه الوقت] وصلت لـ ٩٠٪ من الخطوات المسموحة. اختم الآن بـ done واذكر بصدق ما تم وما تبقّى.' : '');
        const reqContents = compactContents(contents, 10);
        let data = await callApi(curModel, sysText, reqContents, tools);
        let reply = data.candidates?.[0]?.content;
        const empty = (r) => !r || !r.parts || !r.parts.some((x) => (x.text && x.text.trim() && !x.thought) || x.functionCall);
        if (empty(reply)) { data = await callApi(curModel, sysText, reqContents, tools); reply = data.candidates?.[0]?.content; }
        if (empty(reply)) {
          const why = data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason || 'غير معروف';
          throw new Error('النموذج أرجع رداً فارغاً (السبب: ' + why + '). أعد صياغة الطلب أو جرّب /model آخر.');
        }
        contents.push(reply);
        reply.parts.filter((x) => x.text && x.text.trim() && !x.thought).forEach((x) => log('\n' + x.text.trim()));
        const calls = reply.parts.filter((x) => x.functionCall);
        if (!calls.length) {
          const unv = [...editedFiles].filter((f) => /\.(js|html|mjs|cjs)$/i.test(f) && !checkedFiles.has(f));
          const verdict = computeVerdict({ edited: editedFiles.size > 0, checksPassed, checksFailed, unverifiedFiles: unv });
          return { summary: '', verdict };
        }
        const results = []; let summary = null;
        for (const { functionCall: fc } of calls) {
          if (fc.name === 'done') {
            const unv = [...editedFiles].filter((f) => /\.(js|html|mjs|cjs)$/i.test(f) && !checkedFiles.has(f));
            if (unv.length && gateBounces < 2 && step < maxSteps - 1) {
              gateBounces++;
              const errs = [];
              for (const uf of unv) {
                const r = await tool('check_js', { path: uf });
                if (!r.startsWith('سليم')) errs.push(`${uf}: ${r}`);
              }
              if (errs.length) {
                results.push({ functionResponse: { name: 'done', response: { result: '⚠ [بوابة التحقق] أُوقف الإنهاء لأن الفحص كشف أخطاء يجب إصلاحها أولاً:\n' + errs.join('\n') } } });
                continue;
              }
            }
            summary = fc.args?.summary || '';
            results.push({ functionResponse: { name: 'done', response: { result: 'تم' } } });
            continue;
          }
          const sig = guard.sigOf(fc.name, fc.args);
          const blocked = guard.check(fc.name, sig);
          if (blocked) {
            log(yellow('  ⚠ حارس التكرار أوقف خطوة مكررة: ' + fc.name));
            results.push({ functionResponse: { name: fc.name, response: { result: blocked } } });
            continue;
          }
          const obs = await tool(fc.name, fc.args || {});
          const note = guard.record(fc.name, sig, obs);
          results.push({ functionResponse: { name: fc.name, response: { result: trimObs(obs + note, 6000) } } });
        }
        contents.push({ role: 'user', parts: results });
        if (summary !== null) {
          const unv = [...editedFiles].filter((f) => /\.(js|html|mjs|cjs)$/i.test(f) && !checkedFiles.has(f));
          const verdict = computeVerdict({ edited: editedFiles.size > 0, checksPassed, checksFailed, unverifiedFiles: unv });
          return { summary, verdict };
        }
      }
      const unv = [...editedFiles].filter((f) => /\.(js|html|mjs|cjs)$/i.test(f) && !checkedFiles.has(f));
      return { summary: '⏹️ وصلت للحد الأقصى من الخطوات في هذه الرسالة، قل «كمّل» لأتابع', verdict: computeVerdict({ edited: editedFiles.size > 0, checksPassed, checksFailed, unverifiedFiles: unv }) };
    } catch (e) { contents = contents.slice(0, mark); throw e; }
  }

  return {
    send,
    reset: () => { contents = []; loadedSkills = []; },
    size: () => contents.length,
    model: () => curModel,
    setModel: (m) => { curModel = m; },
    weakModel: () => curWeakModel,
    setWeakModel: (m) => { curWeakModel = m || null; },
    skills: () => discoverSkills(root),
    plugins: () => discoverPlugins(root),
  };
}

async function run(o) { return createSession(o).send(o.task); }

module.exports = { run, createSession, checkJs, systemPrompt, colors: { dim, red, green, yellow, cyan, bold } };
