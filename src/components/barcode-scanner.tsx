"use client";

import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";

export default function BarcodeScanner({ onDetected, onClose, allowQr=false }: { onDetected: (code: string) => void; onClose: () => void; allowQr?:boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");
  useEffect(() => {
    const reader = new BrowserMultiFormatReader();
    let active = true;
    let controls: { stop: () => void } | undefined;
    void reader.decodeFromConstraints({video:{facingMode:{ideal:"environment"}}}, videoRef.current!, (result, _err, ctrl) => {
      controls = ctrl;
      if (!active) { ctrl.stop(); return; }
      if (active && result) { active = false; ctrl.stop(); onDetected(result.getText()); }
    }).then(ctrl=>{controls=ctrl;if(!active)ctrl.stop();}).catch((e: unknown) => {if(active)setError(e instanceof Error ? e.message : "Kamera açıla bilmədi.");});
    return () => { active = false; controls?.stop(); };
  }, [onDetected]);
  return <div className="scanner-backdrop"><section className="scanner-card">
    <div className="scanner-heading"><strong>{allowQr?"Barkod / QR skaneri":"Barkod skaneri"}</strong><button onClick={onClose}>Bağla</button></div>
    <video ref={videoRef} className="scanner-video" muted playsInline />
    <p className="small-muted">Barkodu kamera çərçivəsinə gətir. Kamera icazəsi tələb oluna bilər.</p>
    {error && <p className="notice">Kamera xətası: {error}. Barkodu əl ilə daxil edə bilərsən.</p>}
    <form onSubmit={(e) => { e.preventDefault(); if ((allowQr&&manual.trim().length>0&&manual.trim().length<=4096)||/^[0-9]{8,14}$/.test(manual.trim())) onDetected(manual.trim()); else setError("Barkod 8–14 rəqəm olmalıdır."); }} className="scanner-manual">
      <input value={manual} onChange={e=>setManual(e.target.value)} inputMode={allowQr?"text":"numeric"} placeholder={allowQr?"Barkod və ya QR mətni":"Barkodu əl ilə yaz"} maxLength={allowQr?4096:14} />
      <button type="submit">Təsdiqlə</button>
    </form>
  </section></div>;
}
