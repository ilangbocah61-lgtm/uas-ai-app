import { GoogleGenAI } from '@google/genai';

const SYSTEM_INSTRUCTION =
  'Anda adalah asisten AI yang ramah, jelas, dan membantu. Jawab pertanyaan pengguna dengan akurat dalam bahasa yang sama dengan pengguna.';

/**
 * Generate an AI reply using the full session history as context.
 * @param {Array<{role: string, content: string}>} history
 * @returns {Promise<string>}
 */
export async function generateAIReply(history) {
  const provider = (process.env.AI_PROVIDER || 'gemini').toLowerCase();

  if (provider === 'demo') {
    const lastUserMsg = [...history].reverse().find((m) => m.role === 'user')?.content || '';
    const turnCount = history.filter((m) => m.role === 'user').length;
    return `[Demo Mode - Pesan ke-${turnCount} pada sesi ini]\n\nPertanyaan Anda: "${lastUserMsg}"\n\nServer AI aktif dan riwayat percakapan berhasil disimpan ke SQLite. Untuk jawaban AI sungguhan, isi GEMINI_API_KEY atau OPENAI_API_KEY di file server/.env dan ubah AI_PROVIDER.`;
  }

  if (provider === 'openai') {
    return callOpenAI(history);
  }

  if (provider === 'ollama') {
    return callOllama(history);
  }

  return callGemini(history);
}

async function callOllama(history) {
  const baseUrl = (process.env.OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/+$/, '');
  const model = process.env.OLLAMA_MODEL || 'llama3.2';

  const messages = [
    { role: 'system', content: SYSTEM_INSTRUCTION },
    ...history.map((msg) => ({
      role: msg.role,
      content: msg.content,
    })),
  ];

  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Ollama error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  return data.message?.content || 'Maaf, Ollama tidak mengembalikan jawaban.';
}

async function callGemini(history) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY belum diisi di server/.env');
  }

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const ai = new GoogleGenAI({ apiKey });

  const contents = history.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }],
  }));

  const response = await ai.models.generateContent({
    model,
    contents,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
    },
  });

  return response.text || 'Maaf, AI tidak mengembalikan jawaban.';
}

async function callOpenAI(history) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY belum diisi di server/.env');
  }

  const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
  const messages = [
    { role: 'system', content: SYSTEM_INSTRUCTION },
    ...history.map((msg) => ({
      role: msg.role,
      content: msg.content,
    })),
  ];

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content || 'Maaf, AI tidak mengembalikan jawaban.';
}
