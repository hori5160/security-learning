// 回答の正誤だけを集計する。DOMの内容やリンク先は収集しない。
(function () {
  const KEY_EVENTS = "sec_learn_events";
  const KEY_SESSION = "sec_learn_session_id";
  const MAX_EVENTS = 500;

  function answer(event) {
    if (event?.event_type !== "decision" || event.target !== "quiz_answer") return null;
    const { q, isCorrect } = event.meta ?? {};
    if (!Number.isInteger(q) || q < 1 || q > 10 || typeof isCorrect !== "boolean") return null;
    if (typeof event.ts !== "string" || !Number.isFinite(Date.parse(event.ts))) return null;
    return {
      ts: new Date(event.ts).toISOString(),
      session_id: /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(event.session_id)
        ? String(event.session_id) : "unknown",
      event_type: "decision", target: "quiz_answer", meta: { q, isCorrect }
    };
  }

  function loadEvents() {
    try {
      const rows = JSON.parse(localStorage.getItem(KEY_EVENTS) || "[]");
      if (!Array.isArray(rows)) return [];
      return rows.map(answer).filter(Boolean).slice(-MAX_EVENTS);
    } catch { return []; }
  }

  function getOrCreateSession() {
    let id = localStorage.getItem(KEY_SESSION);
    if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY_SESSION, id);
    }
    return id;
  }

  function log(event_type, target, meta) {
    try {
      const row = answer({ event_type, target, meta, ts: new Date().toISOString() });
      if (!row) return;
      row.session_id = getOrCreateSession();
      const rows = loadEvents().slice(1 - MAX_EVENTS);
      rows.push(row);
      localStorage.setItem(KEY_EVENTS, JSON.stringify(rows));
    } catch {
      // 記録できなくてもクイズの処理は続行する。
    }
  }

  function download(filename, text) {
    const blob = new Blob([text], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function exportJSON() {
    const events = loadEvents();
    download(`behavior_log_${getOrCreateSession()}.json`, JSON.stringify(events, null, 2));
  }

  function exportCSV() {
    const events = loadEvents();
    const header = ["ts","session_id","event_type","target","meta_json"];
    const rows = events.map(e => ([
      e.ts, e.session_id, e.event_type, e.target, JSON.stringify(e.meta)
    ]).map(v => `"${String(v).replaceAll('"','""')}"`).join(","));
    const csv = [header.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `behavior_log_${getOrCreateSession()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  window.SecLogger = {
    // 既存画面からの呼び出しに対応し、開始・終了操作は記録しない。
    startScenario() {},
    endSession() {},
    log, exportJSON, exportCSV,
    clearLogs() { localStorage.removeItem(KEY_EVENTS); }
  };
})();
