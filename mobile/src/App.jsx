import React, { useEffect, useRef, useState } from 'react';
import {
  App as F7App,
  Block,
  BlockTitle,
  Button,
  Link,
  List,
  ListInput,
  ListItem,
  Message,
  Messagebar,
  Messages,
  Navbar,
  NavLeft,
  NavRight,
  NavTitle,
  Page,
  Panel,
  View,
  f7,
} from 'framework7-react';

const DEFAULT_API_URL =
  import.meta.env.VITE_API_BASE_URL || 'https://uas-ai-server-web-production.up.railway.app';

export default function App() {
  const [apiUrl, setApiUrl] = useState(
    () => localStorage.getItem('mobile_ai_server_url') || DEFAULT_API_URL
  );
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messageText, setMessageText] = useState('');
  const [loading, setLoading] = useState(false);

  const baseUrl = apiUrl.replace(/\/+$/, '');

  // Nilai terbaru untuk dibaca oleh auto refresh; version naik tiap ada aksi pengguna.
  const live = useRef({
    activeSessionId: null,
    latestId: null,
    busy: false,
    draft: false,
    version: 0,
  });
  live.current.activeSessionId = activeSessionId;
  live.current.busy = loading;

  // Auto refresh: ambil perubahan dari perangkat lain (mis. web) setiap 3 detik.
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

      const { activeSessionId: current, latestId, draft } = live.current;
      const newest = list[0]?.id ?? null;
      // Ikut pindah ke percakapan terbaru hanya jika sedang membuka yang terbaru.
      const follow = !current || current === latestId || !list.some((s) => s.id === current);
      // Halaman "Chat baru" tetap kosong sampai pengguna mengirim atau memilih chat.
      const target = draft ? null : follow ? newest : current;

      let nextMessages = [];
      if (target) {
        const detail = await fetch(`${baseUrl}/api/sessions/${target}`);
        if (!detail.ok) return;
        nextMessages = (await detail.json()).messages || [];
        if (outdated()) return;
      }

      live.current.latestId = newest;
      setSessions(list);
      setActiveSessionId(target);
      // Biarkan daftar lama jika tidak berubah, agar posisi scroll tidak bergeser.
      setMessages((prev) =>
        prev.map((m) => m.id).join() === nextMessages.map((m) => m.id).join()
          ? prev
          : nextMessages
      );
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

  useEffect(() => {
    localStorage.setItem('mobile_ai_server_url', baseUrl);
    fetchSessions();
  }, [baseUrl]);

  async function fetchSessions() {
    try {
      const res = await fetch(`${baseUrl}/api/sessions`);
      if (!res.ok) throw new Error('Gagal memuat daftar session');
      const data = await res.json();
      setSessions(data);
      live.current.latestId = data[0]?.id ?? null;
      if (data.length > 0 && !activeSessionId) {
        selectSession(data[0].id);
      }
    } catch (err) {
      f7.toast
        ?.create({
          text: `Server tidak terjangkau (${baseUrl})`,
          closeTimeout: 2500,
        })
        .open();
    }
  }

  async function selectSession(sessionId) {
    try {
      live.current.version += 1;
      live.current.activeSessionId = sessionId;
      live.current.draft = false;
      setActiveSessionId(sessionId);
      const res = await fetch(`${baseUrl}/api/sessions/${sessionId}`);
      if (!res.ok) throw new Error('Gagal memuat session');
      const data = await res.json();
      setMessages(data.messages || []);
      f7.panel?.close('left');
    } catch (err) {
      f7.dialog?.alert(err.message, 'Error');
    }
  }

  async function createNewSession() {
    try {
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
      f7.panel?.close('left');
      return created.id;
    } catch (err) {
      f7.dialog?.alert(err.message, 'Error');
      return null;
    }
  }

  async function handleDeleteSession(sessionId) {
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
      f7.dialog?.alert(err.message, 'Error');
    }
  }

  async function sendMessage() {
    const text = messageText.trim();
    if (!text || loading) return;

    setMessageText('');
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

      const tempMsg = {
        id: `temp-${Date.now()}`,
        role: 'user',
        content: text,
      };
      setMessages((prev) => [...prev, tempMsg]);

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
        ...prev.filter((m) => m.id !== tempMsg.id),
        data.userMessage,
        data.assistantMessage,
      ]);

      await fetchSessions();
    } catch (err) {
      f7.dialog?.alert(err.message, 'Error');
    } finally {
      setLoading(false);
    }
  }

  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const isEmpty = messages.length === 0 && !loading;

  // Halaman kosong saja; percakapan baru disimpan saat pesan pertama dikirim.
  function startNewChat() {
    live.current.version += 1;
    live.current.activeSessionId = null;
    live.current.latestId = null;
    live.current.draft = true;
    setActiveSessionId(null);
    setMessages([]);
    f7.panel?.close('left');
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

  return (
    <F7App theme="md" name="AI Assistant" darkMode={false} colors={{ primary: '#7c3aed' }}>
      {/* Drawer Kiri: Daftar Session & Pengaturan Server */}
      <Panel left cover>
        <Page>
          <div className="brand">
            <Logo /> AI Assistant
          </div>
          <Block>
            <Button outline round onClick={startNewChat}>
              + Chat baru
            </Button>
          </Block>

          {sessions.length === 0 && <Block className="empty-hint">Belum ada percakapan.</Block>}
          {groups.map((group) => (
            <React.Fragment key={group.label}>
              <BlockTitle>{group.label}</BlockTitle>
              <List className="session-list">
                {group.items.map((s) => (
                  <ListItem
                    key={s.id}
                    link="#"
                    noChevron
                    title={s.title}
                    className={s.id === activeSessionId ? 'active' : ''}
                    onClick={() => selectSession(s.id)}
                  >
                    <Link
                      slot="after"
                      className="btn-delete"
                      aria-label="Hapus percakapan"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSession(s.id);
                      }}
                    >
                      ×
                    </Link>
                  </ListItem>
                ))}
              </List>
            </React.Fragment>
          ))}

          <BlockTitle>Pengaturan</BlockTitle>
          <List>
            <ListInput
              label="URL Server AI"
              type="url"
              placeholder="https://server-anda.onrender.com"
              value={apiUrl}
              onInput={(e) => setApiUrl(e.target.value)}
            />
          </List>
        </Page>
      </Panel>

      {/* Halaman Utama Chat */}
      <View main>
        <Page>
          <Navbar>
            <NavLeft>
              <Link panelOpen="left" aria-label="Riwayat">
                <Icon path="M4 7h16M4 12h16M4 17h10" />
              </Link>
            </NavLeft>
            <NavTitle>{activeSession?.title}</NavTitle>
            <NavRight>
              <Link onClick={startNewChat} aria-label="Chat baru">
                <Icon path="M12 5v14M5 12h14" />
              </Link>
            </NavRight>
          </Navbar>

          <Messagebar
            placeholder="Kirim pesan ke AI"
            value={messageText}
            onInput={(e) => setMessageText(e.target.value)}
            disabled={loading}
          >
            <Link slot="inner-end" className="btn-send" aria-label="Kirim" onClick={sendMessage}>
              <Icon path="M12 19V5M5 12l7-7 7 7" />
            </Link>
          </Messagebar>

          {isEmpty && (
            <div className="welcome">
              <Logo />
              <p>Ada yang bisa saya bantu?</p>
            </div>
          )}

          <Messages>
            {messages.map((msg) => (
              <Message
                key={msg.id}
                type={msg.role === 'user' ? 'sent' : 'received'}
                text={msg.content}
              >
                {msg.role !== 'user' && <Logo slot="start" />}
              </Message>
            ))}

            {loading && (
              <Message type="received" typing>
                <Logo slot="start" />
              </Message>
            )}
          </Messages>
        </Page>
      </View>
    </F7App>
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

function Icon({ path }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}
