"use client";

// Makes the value for SNAPCHAT_APPROVAL_PIN_HASH. Everything happens in this
// browser tab (Web Crypto); the PIN is never sent anywhere.

import { useState } from "react";

const ITERATIONS = 310000;
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));

export default function PinHash() {
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [out, setOut] = useState("");
  const [err, setErr] = useState("");

  async function make() {
    setErr(""); setOut("");
    if (pin.length < 6 || pin.length > 64) return setErr("الـ PIN لازم يكون من 6 لـ 64 حرف/رقم.");
    if (pin !== again) return setErr("الـ PIN مش متطابق.");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
    setOut(`pbkdf2:${ITERATIONS}:${b64(salt)}:${b64(bits)}`);
    setPin(""); setAgain("");
  }

  return (
    <main dir="rtl" style={{ maxWidth: 640, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 20 }}>عمل PIN الموافقة</h1>
      <p>اكتب PIN محدش يعرفه غيرك (ماتكتبوش في أي شات). الصفحة دي بتحسب منه كود متشفر في المتصفح بس، والـ PIN نفسه مش بيتبعت لأي مكان.</p>
      <input type="password" placeholder="PIN" value={pin} onChange={(e) => setPin(e.target.value)} style={{ padding: 8, display: "block", marginBottom: 8 }} />
      <input type="password" placeholder="PIN تاني" value={again} onChange={(e) => setAgain(e.target.value)} style={{ padding: 8, display: "block", marginBottom: 8 }} />
      <button onClick={make} style={{ padding: "8px 16px" }}>اعمل الكود</button>
      {err && <p style={{ color: "#b42318" }}>{err}</p>}
      {out && (
        <div style={{ marginTop: 16 }}>
          <p>انسخ السطر ده وحطه في Vercel كقيمة لـ <code>SNAPCHAT_APPROVAL_PIN_HASH</code> (Production)، وبعدها اعمل Redeploy:</p>
          <textarea readOnly value={out} style={{ width: "100%", height: 80, direction: "ltr" }} onFocus={(e) => e.target.select()} />
        </div>
      )}
    </main>
  );
}
