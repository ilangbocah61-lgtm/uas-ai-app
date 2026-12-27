import { useEffect, useRef, useState } from 'react';

const DEFAULT_API_URL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.PROD ? window.location.origin : 'http://localhost:3001');

export default function App() {
  const [apiUrl, setApiUrl] = useState(
    () => localStorage.getItem('ai_server_url') || DEFAULT_API_URL
  );
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const chatEndRef = useRef(null);
  // Nilai terbaru untuk dibaca oleh auto refresh; version naik tiap ada aksi pengguna.
  const live = useRef({ activeSessionId: null, latestId: null, busy: false, version: 0 });
  live.current.activeSessionId = activeSessionId;
  live.current.busy = loading;

  const baseUrl = apiUrl.replace(/\/+$/, '');

  useEffect(() => {
    localStorage.setItem('ai_server_url', baseUrl);
    fetchSessions();
  }, [baseUrl]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  // Auto refresh: ambil perubahan dari perangkat lain (mis. APK) setiap 3 detik.
  useEffect(() => {
    let stopped = false;
    let timer;

    async function sync() {
      const { busy, version } = live.current;
      if (busy || document.hidden) return;
      const outdated = () => stopped || live.current.version !== version || live.current.busy;

      const res = await fetch(`${baseUrl}/api/sessions`);
      if (!res.ok) return;
      const list = await res.json();
      if (outdated()) return;

      const { activeSessionId: current, latestId } = live.current;
      const newest = list[0]?.id ?? null;
      // Ikut pindah ke percakapan terbaru hanya jika sedang membuka yang terbaru.
      const follow =
        !current || current === latestId || !list.some((s) => s.id === current);
      const target = follow ? newest : current;

      let nextMessages = [];
      if (target) {
        const detail = await fetch(`${baseUrl}/api/sessions/${target}`);
        if (!detail.ok) return;
        nextMessages = (await detail.json()).messages || [];
        if (outdated()) return;
      }

      live.current.latestId = newest;
      setError('');
      setSessions(list);
      setActiveSessionId(target);
      setMessages(nextMessages);
    }

    async function loop() {
      try {
        await sync();
      } catch {
        // Server sedang tidak bisa dihubungi; coba lagi di putaran berikutnya.
      }
      if (!stopped) timer = setTimeout(loop, 3000);
    }

    loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [baseUrl]);

  async function fetchSessions() {
    try {
      setError('');
      const res = await fetch(`${baseUrl}/api/sessions`);
      if (!res.ok) throw new Error('Gagal memuat daftar session');
      const data = await res.json();
      setSessions(data);
      live.current.latestId = data[0]?.id ?? null;
      if (data.length > 0 && !activeSessionId) {
        selectSession(data[0].id);
      }
    } catch (err) {
      setError(`Tidak bisa terhubung ke server (${baseUrl}): ${err.message}`);
    }
  }

  async function selectSession(sessionId) {
    try {
      setError('');
      live.current.version += 1;
      live.current.activeSessionId = sessionId;
      setActiveSessionId(sessionId);
      const res = await fetch(`${baseUrl}/api/sessions/${sessionId}`);
      if (!res.ok) throw new Error('Gagal memuat isi session');
      const data = await res.json();
      setMessages(data.messages || []);
    } catch (err) {
      setError(err.message);
    }
  }

  async function createNewSession() {
    try {
      setError('');
      const res = await fetch(`${baseUrl}/api/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Percakapan Baru' }),
      });
      if (!res.ok) throw new Error('Gagal membuat session baru');
      const created = await res.json();
      live.current.version += 1;
      live.current.latestId = created.id;
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      setMessages([]);
      return created.id;
    } catch (err) {
      setError(err.message);
      return null;
    }
  }

  async function handleDeleteSession(e, sessionId) {
    e.stopPropagation();
    try {
      const res = await fetch(`${baseUrl}/api/sessions/${sessionId}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Gagal menghapus session');
      live.current.version += 1;
      const updated = sessions.filter((s) => s.id !== sessionId);
      setSessions(updated);
      if (activeSessionId === sessionId) {
        if (updated.length > 0) {
          selectSession(updated[0].id);
        } else {
          setActiveSessionId(null);
          setMessages([]);
        }
      }
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSend(e) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    setError('');
    setInput('');
    setLoading(true);
    live.current.version += 1;

    try {
      let targetSessionId = activeSessionId;
      if (!targetSessionId) {
        targetSessionId = await createNewSession();
        if (!targetSessionId) {
          setLoading(false);
          return;
        }
      }

      const tempUserMsg = {
        id: `temp-${Date.now()}`,
        role: 'user',
        content: text,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tempUserMsg]);

      const res = await fetch(`${baseUrl}/api/sessions/${targetSessionId}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mendapatkan jawaban AI');
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempUserMsg.id),
        data.userMessage,
        data.assistantMessage,
      ]);

      await fetchSessions();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  const activeSession = sessions.find((s) => s.id === activeSessionId);

  return (
    <div className="page">
      <header className="topbar">
        <button className="link" onClick={() => setSidebarOpen(true)}>
          Arsip
        </button>
        <h1>{activeSession ? activeSession.title : 'Tanya apa saja'}</h1>
        <button className="link" onClick={createNewSession}>
          Tulis baru
        </button>
      </header>

      {sidebarOpen && <div className="backdrop" onClick={() => setSidebarOpen(false)} />}
      <aside className={`drawer ${sidebarOpen ? 'open' : ''}`} inert={!sidebarOpen}>
        <div className="drawer-header">
          <h2>Arsip</h2>
          <button className="link" onClick={() => setSidebarOpen(false)}>
            Tutup
          </button>
        </div>

        <div className="session-list">
          {sessions.length === 0 ? (
            <p className="empty-hint">Belum ada percakapan.</p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className={`session-item ${s.id === activeSessionId ? 'active' : ''}`}
                onClick={() => {
                  selectSession(s.id);
                  setSidebarOpen(false);
                }}
              >
                <div className="session-info">
                  <span className="session-title">{s.title}</span>
                  <span className="session-meta">
                    {new Date(s.updated_at).toLocaleString('id-ID', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
                <button
                  className="btn-delete"
                  title="Hapus percakapan"
                  onClick={(e) => handleDeleteSession(e, s.id)}
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>

        <details className="settings">
          <summary>Pengaturan</summary>
          <label htmlFor="server-url">URL Server AI</label>
          <input
            id="server-url"
            type="text"
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
            placeholder="http://localhost:3001"
          />
        </details>
      </aside>

      {error && <div className="error-banner">{error}</div>}

      <main className="thread">
        <div className="column">
          {messages.length === 0 && !loading ? (
            <p className="welcome">Apa yang ingin kamu tahu hari ini?</p>
          ) : (
            messages.map((msg) => (
              <article key={msg.id} className={`entry ${msg.role}`}>
                {msg.content}
              </article>
            ))
          )}
          {loading && <p className="typing">Sedang menulis jawaban…</p>}
          <div ref={chatEndRef} />
        </div>
      </main>

      <form className="composer" onSubmit={handleSend}>
        <div className="column composer-row">
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Tulis pertanyaanmu…"
            aria-label="Pertanyaan"
            disabled={loading}
          />
          <button type="submit" className="btn-send" disabled={loading || !input.trim()}>
            Kirim
          </button>
        </div>
      </form>
    </div>
  );
}
