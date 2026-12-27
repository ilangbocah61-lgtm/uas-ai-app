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
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const chatEndRef = useRef(null);

  const baseUrl = apiUrl.replace(/\/+$/, '');

  useEffect(() => {
    localStorage.setItem('ai_server_url', baseUrl);
    fetchSessions();
  }, [baseUrl]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function fetchSessions() {
    try {
      setError('');
      const res = await fetch(`${baseUrl}/api/sessions`);
      if (!res.ok) throw new Error('Gagal memuat daftar session');
      const data = await res.json();
      setSessions(data);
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
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : 'closed'}`}>
        <div className="sidebar-header">
          <h2>AI Sessions</h2>
          <button className="btn-primary" onClick={createNewSession}>
            + Chat Baru
          </button>
        </div>

        <div className="session-list">
          {sessions.length === 0 ? (
            <p className="empty-hint">Belum ada riwayat percakapan.</p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className={`session-item ${s.id === activeSessionId ? 'active' : ''}`}
                onClick={() => selectSession(s.id)}
              >
                <div className="session-info">
                  <span className="session-title">{s.title}</span>
                  <span className="session-meta">
                    {new Date(s.updated_at).toLocaleString('id-ID', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
                <button
                  className="btn-delete"
                  title="Hapus session"
                  onClick={(e) => handleDeleteSession(e, s.id)}
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>

        <div className="sidebar-footer">
          <label htmlFor="server-url">URL Server AI:</label>
          <input
            id="server-url"
            type="text"
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
            placeholder="http://localhost:3001"
          />
        </div>
      </aside>

      <main className="chat-main">
        <header className="chat-header">
          <button
            className="btn-toggle"
            onClick={() => setSidebarOpen((prev) => !prev)}
            title="Toggle Sidebar"
          >
            ☰
          </button>
          <div>
            <h1>{activeSession ? activeSession.title : 'AI Assistant (Web)'}</h1>
            <span className="session-id-badge">
              {activeSession ? `Session ID: ${activeSession.id.slice(0, 8)}...` : 'Siap memulai sesi baru'}
            </span>
          </div>
        </header>

        {error && <div className="error-banner">{error}</div>}

        <div className="messages-container">
          {messages.length === 0 ? (
            <div className="welcome-box">
              <h3>Mulai Percakapan dengan AI</h3>
              <p>
                Semua pertanyaan dan jawaban AI otomatis disimpan ke dalam <strong>Session</strong>{' '}
                di server, sehingga bisa dibuka kembali kapan saja di Website maupun Mobile.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <div key={msg.id} className={`message-row ${msg.role}`}>
                <div className="message-bubble">
                  <div className="message-role">
                    {msg.role === 'user' ? 'Anda' : 'AI Assistant'}
                  </div>
                  <div className="message-content">{msg.content}</div>
                </div>
              </div>
            ))
          )}
          {loading && (
            <div className="message-row assistant">
              <div className="message-bubble typing">AI sedang mengetik...</div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <form className="chat-input-bar" onSubmit={handleSend}>
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Tulis pertanyaan untuk AI... (Enter untuk kirim)"
            disabled={loading}
          />
          <button type="submit" className="btn-send" disabled={loading || !input.trim()}>
            Kirim
          </button>
        </form>
      </main>
    </div>
  );
}
