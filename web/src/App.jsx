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
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 760);
  const chatEndRef = useRef(null);
  // Nilai terbaru untuk dibaca oleh auto refresh; version naik tiap ada aksi pengguna.
  const live = useRef({ activeSessionId: null, latestId: null, busy: false, draft: false, version: 0 });
  live.current.activeSessionId = activeSessionId;
  live.current.busy = loading;

  const baseUrl = apiUrl.replace(/\/+$/, '');

  useEffect(() => {
    localStorage.setItem('ai_server_url', baseUrl);
    fetchSessions();
  }, [baseUrl]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSessionId, messages.length, loading]);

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
      // Halaman "Chat baru" tetap kosong sampai pengguna mengirim atau memilih chat.
      const target = live.current.draft ? null : follow ? newest : current;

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
      live.current.draft = false;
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
      live.current.draft = false;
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
  const isEmpty = messages.length === 0 && !loading;

  function closeOnMobile() {
    if (window.innerWidth <= 760) setSidebarOpen(false);
  }

  // Halaman kosong saja; percakapan baru disimpan saat pesan pertama dikirim.
  function startNewChat() {
    live.current.version += 1;
    live.current.activeSessionId = null;
    live.current.latestId = null;
    live.current.draft = true;
    setActiveSessionId(null);
    setMessages([]);
    setError('');
    closeOnMobile();
  }

  // Kelompokkan riwayat berdasarkan tanggal.
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const groups = [];
  for (const s of sessions) {
    const age = (startOfToday - new Date(s.updated_at).setHours(0, 0, 0, 0)) / 86400000;
    const label =
      age <= 0 ? 'Hari ini' : age <= 1 ? 'Kemarin' : age <= 7 ? '7 hari terakhir' : 'Lebih lama';
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(s);
  }

  const composer = (
    <form className="composer" onSubmit={handleSend}>
      <textarea
        rows={1}
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Kirim pesan ke AI"
        aria-label="Pertanyaan"
        disabled={loading}
      />
      <button
        type="submit"
        className="btn-send"
        aria-label="Kirim"
        disabled={loading || !input.trim()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </button>
    </form>
  );

  return (
    <div className="page">
      {sidebarOpen && <div className="backdrop" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} inert={!sidebarOpen}>
        <div className="sidebar-inner">
          <div className="brand-row">
            <span className="brand">
              <Logo /> AI Assistant
            </span>
            <button className="icon-btn" title="Tutup sidebar" onClick={() => setSidebarOpen(false)}>
              <PanelIcon />
            </button>
          </div>

          <button className="new-chat" onClick={startNewChat}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            Chat baru
          </button>

          <div className="session-list">
            {sessions.length === 0 && <p className="empty-hint">Belum ada percakapan.</p>}
            {groups.map((group) => (
              <section key={group.label}>
                <h2>{group.label}</h2>
                {group.items.map((s) => (
                  <div
                    key={s.id}
                    className={`session-item ${s.id === activeSessionId ? 'active' : ''}`}
                    onClick={() => {
                      selectSession(s.id);
                      closeOnMobile();
                    }}
                  >
                    <span className="session-title">{s.title}</span>
                    <button
                      className="btn-delete"
                      title="Hapus percakapan"
                      onClick={(e) => handleDeleteSession(e, s.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </section>
            ))}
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
        </div>
      </aside>

      <main className={`main ${isEmpty ? 'is-empty' : ''}`}>
        <header className="topbar">
          {!sidebarOpen && (
            <>
              <button className="icon-btn" title="Buka sidebar" onClick={() => setSidebarOpen(true)}>
                <PanelIcon />
              </button>
              <button className="icon-btn" title="Chat baru" onClick={startNewChat}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
            </>
          )}
          <h1>{isEmpty ? '' : activeSession?.title}</h1>
        </header>

        {error && <div className="error-banner">{error}</div>}

        {isEmpty ? (
          <div className="welcome">
            <p>
              <Logo /> Ada yang bisa saya bantu?
            </p>
            {composer}
          </div>
        ) : (
          <>
            <div className="thread">
              <div className="column">
                {messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="entry user">
                      {msg.content}
                    </div>
                  ) : (
                    <div key={msg.id} className="entry assistant">
                      <Logo />
                      <div className="answer">{msg.content}</div>
                    </div>
                  )
                )}
                {loading && (
                  <div className="entry assistant">
                    <Logo />
                    <div className="answer typing">Sedang berpikir…</div>
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
            </div>
            <div className="dock">
              {composer}
              <p>Jawaban AI bisa keliru, periksa kembali informasi penting.</p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function Logo() {
  return (
    <span className="logo" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" />
      </svg>
    </span>
  );
}

function PanelIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 5h16v14H4zM9 5v14" />
    </svg>
  );
}
