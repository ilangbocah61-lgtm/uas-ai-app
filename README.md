# UAS AI Server + Website + Mobile (NIM Akhir 0, 3, 4, 6, 7)

Proyek ini terdiri dari 3 bagian:
1. `server/` — Server AI Online (Node.js + Express + SQLite + Ollama / Gemini / OpenAI)
2. `web/` — Aplikasi Website (React + Vite)
3. `mobile/` — Aplikasi Mobile (Framework7 + React + Cordova untuk Android APK)

---

## 1. Menjalankan Server AI (`server/`)

```powershell
cd server
npm install
```

Atur provider di `server/.env`:
- **Ollama (lokal):** `AI_PROVIDER=ollama` (jalankan `ollama serve` terlebih dahulu)
- **Gemini API:** `AI_PROVIDER=gemini` dan isi `GEMINI_API_KEY=...`
- **OpenAI API:** `AI_PROVIDER=openai` dan isi `OPENAI_API_KEY=...`
- **Demo Mode (uji coba tanpa AI eksternal):** `AI_PROVIDER=demo`

Jalankan server:
```powershell
npm start
```
Server berjalan di `http://localhost:3001` (endpoint cek: `GET /api/health`).

---

## 2. Menjalankan Aplikasi Website (`web/`)

```powershell
cd web
npm install
npm run dev
```
Buka browser ke `http://localhost:5173`.
Atur `VITE_API_BASE_URL` di `web/.env` (atau langsung lewat kolom **URL Server AI** di sidebar) jika server sudah di-deploy online.

---

## 3. Menjalankan & Build APK Aplikasi Mobile (`mobile/` - Framework7 + Cordova)

Preview di browser:
```powershell
cd mobile
npm install
npm run dev
```
Buka `http://localhost:5174` (aktifkan Device Toolbar di DevTools browser untuk tampilan mobile).

Build menjadi Android APK dengan **Cordova** (memerlukan Android SDK & Gradle):
```powershell
cd mobile
npm run build
npx cordova platform add android
npx cordova build android
```
File APK akan tersedia di `mobile/platforms/android/app/build/outputs/apk/debug/app-debug.apk`.
Pastikan URL Server AI di `mobile/.env` (`VITE_API_BASE_URL`) atau di menu **Session -> Konfigurasi Server AI** mengarah ke URL online server Anda (atau `http://10.0.2.2:3001` untuk emulator Android lokal).
