// ناقل أحداث منظم لتنفيذ المهام: الواجهة تستمع للأحداث ولا تعرف تفاصيل النواة الداخلية
export const EVENTS = ['task_start', 'plan', 'step', 'tool_call', 'tool_result', 'approval_request', 'approval_result', 'progress', 'token', 'done', 'failed', 'cancelled'];

export function createEmitter() {
  const subs = new Map(), log = [];
  return {
    on(type, fn) { if (!subs.has(type)) subs.set(type, new Set()); subs.get(type).add(fn); return () => subs.get(type).delete(fn); },
    emit(type, data) {
      if (type !== '*' && !EVENTS.includes(type)) throw new Error('حدث غير معروف: ' + type);
      const ev = { type, at: Date.now(), ...(data || {}) };
      log.push(ev); if (log.length > 500) log.shift();
      for (const k of [type, '*']) for (const fn of subs.get(k) || []) { try { fn(ev); } catch (e) { /* مستمع معطوب لا يوقف المهمة */ } }
      return ev;
    },
    history() { return log.slice(); }
  };
}
