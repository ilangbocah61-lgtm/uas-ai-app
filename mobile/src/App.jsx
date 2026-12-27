import React, { useEffect, useState } from 'react';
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
  MessagesTitle,
  Navbar,
  NavLeft,
  NavRight,
  NavTitle,
  Page,
  Panel,
  View,
  f7,
} from 'framework7-react';

const DEFAULT_API_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001';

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

  return (
    <F7App theme="md" name="AI Assistant" darkMode={false}>
      {/* Drawer Kiri: Daftar Session & Pengaturan Server */}
      <Panel left cover>
        <Page>
          <Navbar title="Riwayat Session" />
          <Block>
            <Button fill round onClick={createNewSession}>
              + Chat Baru
            </Button>
          </Block>

          <BlockTitle>Percakapan Tersimpan</BlockTitle>
          <List strong inset dividersIos>
            {sessions.length === 0 ? (
              <ListItem title="Belum ada session" />
            ) : (
              sessions.map((s) => (
                <ListItem
                  key={s.id}
                  link="#"
                  title={s.title}
                  subtitle={new Date(s.updated_at).toLocaleString('id-ID', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                  selected={s.id === activeSessionId}
                  onClick={() => selectSession(s.id)}
                >
                  <Link
                    slot="after"
                    color="red"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteSession(s.id);
                    }}
                  >
                    Hapus
                  </Link>
                </ListItem>
              ))
            )}
          </List>

          <BlockTitle>Konfigurasi Server AI</BlockTitle>
          <List strong inset>
            <ListInput
              label="URL Server Online"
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
              <Link panelOpen="left">Session</Link>
            </NavLeft>
            <NavTitle>{activeSession ? activeSession.title : 'AI Assistant'}</NavTitle>
            <NavRight>
              <Link onClick={createNewSession}>Baru</Link>
            </NavRight>
          </Navbar>

          <Messages>
            <MessagesTitle>
              {activeSession
                ? `Session: ${activeSession.id.slice(0, 8)}...`
                : 'Kirim pesan untuk memulai session baru'}
            </MessagesTitle>

            {messages.map((msg) => (
              <Message
                key={msg.id}
                type={msg.role === 'user' ? 'sent' : 'received'}
                name={msg.role === 'user' ? 'Anda' : 'AI Assistant'}
                text={msg.content}
              />
            ))}

            {loading && <Message type="received" name="AI Assistant" typing />}
          </Messages>

          <Messagebar
            placeholder="Tanya AI..."
            value={messageText}
            onInput={(e) => setMessageText(e.target.value)}
            disabled={loading}
          >
            <Link slot="inner-end" onClick={sendMessage}>
              Kirim
            </Link>
          </Messagebar>
        </Page>
      </View>
    </F7App>
  );
}
