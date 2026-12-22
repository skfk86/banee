// حارس الوكيل للنماذج الضعيفة والقوية — مستلهم ومكيّف من:
//   - OpenCode (anomalyco/opencode, MIT): ocEdit (مطابقة بدرجات + أقرب الأسطر) وكاشف التكرار
//   - jsonrepair (josdejong/jsonrepair, ISC): إصلاح JSON التالف أو المقطوع
//   - Agent8088 (palindrome-rl/AGENT8088, MIT): كاشف الدوائر المفرغة، ضغط السياق، وحكم التحقق بـ ٤ مستويات

function ocNorm(v) {
  return String(v)
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, '-')
    .replace(/[\u00A0\u2002-\u200A\u202F\u205F\u3000]/g, ' ');
}

function ocFind(content, search) {
  const r = [];
  if (!search) return r;
  let off = 0;
  while ((off = content.indexOf(search, off)) !== -1) {
    r.push({ start: off, end: off + search.length });
    off += search.length;
  }
  return r;
}

function ocFindLines(content, search) {
  const trailing = /\n$/.test(search);
  const expected = search.split('\n');
  if (trailing) expected.pop();
  const lines = [];
  const re = /[^\n]*(?:\n|$)/g;
  let m;
  while ((m = re.exec(content)) && m[0] !== '') {
    const nl = /\n$/.test(m[0]);
    const text = nl ? m[0].slice(0, -1) : m[0];
    lines.push({ start: m.index, end: m.index + m[0].length, text, contentEnd: m.index + text.length, newline: nl });
    if (re.lastIndex >= content.length) break;
  }
  const cands = [];
  lines.forEach((line, i) => {
    const act = lines.slice(i, i + expected.length);
    if (act.length !== expected.length) return;
    if (!act.every((it, li) => ocNorm(it.text.replace(/\s+$/, '')) === ocNorm(expected[li].replace(/\s+$/, '')))) return;
    const last = act[act.length - 1];
    if (trailing && !last.newline) return;
    cands.push({ start: line.start, end: trailing ? last.end : last.contentEnd });
  });
  return cands.reduce((res, c) => {
    if (!res.some((x) => x.end > c.start && x.start < c.end)) res.push(c);
    return res;
  }, []);
}

function ocMissHint(source, oldS, newS) {
  if (String(newS).trim().length >= 20 && ocNorm(source).includes(ocNorm(newS))) {
    return 'النص الجديد موجود أصلاً في الملف، ربما طُبّق هذا التعديل من قبل.';
  }
  const key = (l) => ocNorm(l).replace(/\s+/g, ' ').trim();
  const distinct = (l) => /[\p{L}\p{N}]/u.test(l);
  const lines = source.split('\n');
  const search = String(oldS).split('\n');
  const pos = {}, votes = {};
  lines.forEach((l, i) => {
    const v = key(l);
    if (!distinct(v)) return;
    (pos[v] = pos[v] || []).push(i);
  });
  const wanted = search.filter((l, off) => {
    const v = key(l);
    if (!distinct(v)) return false;
    (pos[v] || []).forEach((i) => { votes[i - off] = (votes[i - off] || 0) + 1; });
    return true;
  }).length;
  let best = [0, 0];
  Object.keys(votes).forEach((k) => { if (votes[k] > best[1]) best = [+k, votes[k]]; });
  if (!best[1] || best[1] * 2 < wanted) return '';
  const matched = [];
  search.forEach((l, off) => {
    const v = key(l), i = best[0] + off;
    if (v !== '' && i >= 0 && i < lines.length && key(lines[i]) === v) matched.push(i);
  });
  if (!matched.length) return '';
  const from = matched[0], to = Math.min(matched[matched.length - 1] + 1, from + 12);
  return 'أقرب الأسطر في الملف:\n' + lines.slice(from, to).map((l, k) => `${from + k + 1}\t${l.slice(0, 200)}`).join('\n');
}

function ocEdit(src, oldText, newText, replaceAll = false) {
  const js = String(src || '');
  const find = String(oldText || '').replace(/^\d+[\t|] ?/gm, '').replace(/\r\n/g, '\n');
  const rep = String(newText == null ? '' : newText).replace(/\r\n/g, '\n');
  if (!find) return { err: 'old_text فارغ' };
  if (find === rep) return { err: 'old_text وnew_text متطابقان، لا يوجد تغيير' };
  let ms = ocFind(js, find);
  if (!ms.length) ms = ocFind(ocNorm(js), ocNorm(find));
  if (!ms.length) ms = ocFindLines(js, find);
  if (!ms.length) {
    const toks = find.trim().split(/\s+/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (toks.length && toks[0]) {
      const re = new RegExp(toks.join('\\s*'), 'g');
      let mm;
      while ((mm = re.exec(js))) {
        ms.push({ start: mm.index, end: mm.index + mm[0].length });
        if (!mm[0].length) re.lastIndex++;
      }
    }
  }
  if (!ms.length) {
    const h = ocMissHint(js, find, rep);
    return { err: 'old_text غير موجود في الملف.' + (h ? '\n' + h : ' استخدم search للوصول للنص الفعلي أولاً.') };
  }
  if (ms.length > 1 && !replaceAll) {
    return { err: `old_text موجود في ${ms.length} مواضع: أضف أسطراً حوله ليصبح فريداً.` };
  }
  let out = js;
  ms.slice().sort((a, b) => b.start - a.start).forEach((m) => {
    out = out.slice(0, m.start) + rep + out.slice(m.end);
  });
  const line = js.slice(0, ms[0].start).split('\n').length;
  return { content: out, count: ms.length, line };
}

function jsonRepair(src) {
  let s = String(src || '').trim();
  if (!s) return s;
  const f = s.match(/```(?:json|js|javascript)?\s*\n?([\s\S]*?)```/i);
  if (f && f[1] && /[\[{]/.test(f[1])) s = f[1].trim();
  const i0 = s.indexOf('{'), a0 = s.indexOf('[');
  if (i0 === -1 && a0 === -1) return s;
  const start = i0 === -1 ? a0 : (a0 === -1 ? i0 : Math.min(i0, a0));
  if (start > 0) s = s.slice(start);
  s = s.replace(/[\u201C\u201D\u201E\u201F]/g, '"').replace(/[\u2018\u2019\u201A\u201B]/g, "'");
  let out = '', inStr = false, qChar = '', esc = false;
  const stack = [];
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], nx = s[i + 1];
    if (inStr) {
      if (esc) { out += ch; esc = false; continue; }
      if (ch === '\\') {
        if (nx && /["\\\/bfnrtu']/.test(nx)) { if (nx === "'") { out += "'"; i++; continue; } out += ch; esc = true; continue; }
        out += '\\\\'; continue;
      }
      if (ch === qChar) { out += '"'; inStr = false; qChar = ''; continue; }
      if (ch === '"' && qChar === "'") { out += '\\"'; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') continue;
      if (ch === '\t') { out += '\\t'; continue; }
      out += ch; continue;
    }
    if (ch === '/' && nx === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (ch === '/' && nx === '*') { i += 2; while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++; i++; continue; }
    if (ch === '"' || ch === "'") { inStr = true; qChar = ch; out += '"'; continue; }
    if (ch === '{') { stack.push('}'); out += ch; continue; }
    if (ch === '[') { stack.push(']'); out += ch; continue; }
    if (ch === '}' || ch === ']') {
      out = out.replace(/,\s*$/, '');
      if (stack.length && stack[stack.length - 1] === ch) stack.pop();
      else if (stack.length) {
        while (stack.length && stack[stack.length - 1] !== ch) out += stack.pop();
        if (stack.length) stack.pop(); else continue;
      }
      out += ch;
      if (!stack.length) return out;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < s.length && /[\w$]/.test(s[j])) j++;
      const w = s.slice(i, j);
      let k = j;
      while (k < s.length && /\s/.test(s[k])) k++;
      if (s[k] === ':' && stack[stack.length - 1] === '}') { out += `"${w}"`; i = j - 1; continue; }
      if (w === 'True') out += 'true';
      else if (w === 'False') out += 'false';
      else if (w === 'None' || w === 'undefined') out += 'null';
      else out += w;
      i = j - 1; continue;
    }
    out += ch;
  }
  if (inStr) out += '"';
  out = out.replace(/,\s*$/, '').replace(/:\s*$/, ':null');
  while (stack.length) out += stack.pop();
  return out;
}

function parseJSON(raw) {
  if (raw && typeof raw === 'object') return raw;
  const s = String(raw || '');
  try { return JSON.parse(s); } catch (e) {}
  const m = s.match(/[\[{][\s\S]*[\]}]/);
  try { if (m) return JSON.parse(m[0]); } catch (e) {}
  try { return JSON.parse(jsonRepair(s)); } catch (e) {}
  try { return m ? JSON.parse(jsonRepair(m[0])) : null; } catch (e) { return null; }
}

// قص ذكي لمخرجات الأدوات (٣٠٪ من البداية و٧٠٪ من الذيل لأن نتائج الفحص والأخطاء تكون في الآخر)
function trimObs(s, max = 4000) {
  const t = String(s || '');
  if (t.length <= max) return t;
  const head = Math.floor(max * 0.3), tail = max - head - 40;
  return t.slice(0, head) + `\n… [اختُصر ${t.length - head - tail} حرف] …\n` + t.slice(-tail);
}

// ضغط تاريخ المحادثة عند طول الجلسة (يبقي آخر الرسائل حرفياً ويختصر أقدم مخرجات الأدوات فقط)
function compactContents(contents, keepLastTurns = 10) {
  if (!Array.isArray(contents) || contents.length <= keepLastTurns + 2) return contents;
  const head = contents.slice(0, 1);
  const mid = contents.slice(1, contents.length - keepLastTurns);
  const tail = contents.slice(contents.length - keepLastTurns);
  const compactedMid = mid.map((turn) => ({
    role: turn.role,
    parts: (turn.parts || []).map((p) => {
      if (p.functionResponse && p.functionResponse.response && typeof p.functionResponse.response.result === 'string') {
        const res = p.functionResponse.response.result;
        if (res.length > 500) {
          return {
            functionResponse: {
              name: p.functionResponse.name,
              response: { result: trimObs(res, 420) },
            },
          };
        }
      }
      return p;
    }),
  }));
  return [...head, ...compactedMid, ...tail];
}

// كاشف حلقات الموت (تكرار حرفي + دورات A-B-A-B + تعثر/فشل متكرر + كاش للقراءة)
function createLoopGuard() {
  const sigs = [];
  const cache = new Map();
  let fails = 0, stalls = 0;

  return {
    sigOf(name, args) {
      const a = args || {};
      return JSON.stringify([name, a.path || '', a.pattern || '', a.command || '', a.name || '', a.agent || '', a.old_text ? String(a.old_text).slice(0, 100) : '']);
    },
    check(name, sig) {
      const n = sigs.length;
      if (n >= 3 && sigs[n - 1] !== sig && sigs[n - 2] === sig && sigs[n - 3] === sigs[n - 1]) {
        return '⚠ [كاشف الدورة] دخلت في حلقة مفرغة (A → B → A → B). غيّر الاستراتيجية فوراً: ابحث بكلمة أخرى أو فوّض لـ delegate(architect) أو أنجز بـ edit أو أنهِ بـ done بصدق.';
      }
      if (name !== 'run_command' && name !== 'check_js' && name !== 'todo' && cache.has(sig) && sigs.slice(-6).includes(sig)) {
        return `⚠ [حارس التكرار] نفّذت ${name} بنفس المعاملات للتو ولم تتغير الملفات. النتيجة السابقة:\n${trimObs(cache.get(sig), 600)}\n← استخدمها أو غيّر أسلوبك.`;
      }
      return null;
    },
    record(name, sig, obs) {
      sigs.push(sig);
      const text = String(obs || '');
      if (['read_file', 'search', 'list_dir', 'load_skill'].includes(name)) cache.set(sig, text);
      if (['edit_file', 'write_file'].includes(name) && !/^خطأ/.test(text)) { cache.clear(); fails = 0; stalls = 0; }
      else if (/^خطأ|^أخطاء|^رفض/.test(text)) { fails++; stalls++; }
      else if (['read_file', 'search', 'list_dir'].includes(name)) { stalls++; fails = 0; }
      else if (name === 'check_js' && /^سليم/.test(text)) { fails = 0; }

      if (fails >= 2) {
        return `\n\n⚠ [إعادة تخطيط إجبارية] فشلت ${fails} خطوات متتالية. لا تكرر نفس المحاولة: راجع «أقرب الأسطر» أو ابحث بكلمة أقصر أو فوّض للمخطط delegate(architect).`;
      }
      if (stalls >= 7) {
        stalls = 0;
        return '\n\n⚠ [مراقب التعثر] مضت ٧ خطوات بلا تعديل فعلي. لديك معلومات كافية: نفّذ التعديل الآن أو أنهِ بـ done/اشرح للمطوّر.';
      }
      return '';
    },
    stats() { return { steps: sigs.length, fails, stalls }; },
  };
}

function computeVerdict({ edited, checksPassed, checksFailed, unverifiedFiles }) {
  if (!edited) return { code: 'none', label: 'بدون تعديل ملفات' };
  if (checksFailed > 0) return { code: 'unverified', label: `غير مُتحقَّق ✗ (${checksFailed} أخطاء)` };
  if (unverifiedFiles.length === 0 && checksPassed > 0) return { code: 'verified', label: 'مُتحقَّق ✓' };
  if (checksPassed > 0 && unverifiedFiles.length > 0) return { code: 'partly', label: `تحقّق جزئي ◐ (${unverifiedFiles.join('، ')} لم يُفحص)` };
  return { code: 'unverified', label: 'غير مُتحقَّق ◐ (لم يُشغَّل فحص بعد آخر تعديل)' };
}

module.exports = { ocEdit, ocNorm, jsonRepair, parseJSON, trimObs, compactContents, createLoopGuard, computeVerdict };
