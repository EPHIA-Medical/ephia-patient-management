import React from "react";
import { createPortal } from "react-dom";
import { defaultCorners, detectCorners, evenLight, isUsableQuad, straighten } from "../../utils/docScan";

// Full-screen scanner for phones and tablets: live camera with the detected sheet outlined,
// then a step to correct the corners. Everything happens on the device.

const PREVIEW = 240;

function grab(source, w, h, max) {
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
const pixels = (canvas) => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);

function findSheet(source, w, h) {
  const small = grab(source, w, h, PREVIEW);
  const found = detectCorners(pixels(small));
  return found && found.map((p) => ({ x: (p.x + 0.5) * (w / small.width), y: (p.y + 0.5) * (h / small.height) }));
}

const cameraError = (e) => (e?.name === "NotAllowedError"
  ? "Der Zugriff auf die Kamera ist nicht erlaubt. Du kannst ihn in den Browser-Einstellungen freigeben oder das Foto mit der Kamera-App aufnehmen."
  : "Die Kamera lässt sich hier nicht öffnen. Du kannst das Foto mit der Kamera-App aufnehmen.");

const light = "px-4 py-3 rounded-lg text-sm font-medium bg-white text-gray-900 disabled:opacity-50";
const dark = "px-4 py-3 rounded-lg text-sm font-medium border border-white/40 text-white disabled:opacity-50";

function CropStep({ shot, busy, onBack, onAccept }) {
  const [corners, setCorners] = React.useState(shot.corners);
  const svgRef = React.useRef(null);
  const drag = React.useRef(-1);
  const { width: w, height: h } = shot.canvas;
  const move = (e) => {
    if (drag.current < 0) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svgRef.current.getScreenCTM().inverse());
    const at = { x: Math.min(w, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) };
    setCorners((c) => c.map((old, i) => (i === drag.current ? at : old)));
  };
  const usable = isUsableQuad(corners);
  const r = Math.max(w, h) / 45;
  return (
    <>
      <p className="text-center text-sm text-white px-4 py-3">{shot.found ? "Passen die Ecken? Du kannst sie verschieben." : "Kein Blatt erkannt. Bitte ziehe die Ecken auf das Blatt."}</p>
      <div className="flex-1 min-h-0">
        <svg ref={svgRef} viewBox={`0 0 ${w} ${h}`} className="w-full h-full block" style={{ touchAction: "none" }}
          onPointerMove={move} onPointerUp={() => { drag.current = -1; }} onPointerCancel={() => { drag.current = -1; }}>
          <image href={shot.url} width={w} height={h} />
          <polygon points={corners.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgba(59,130,246,0.18)" stroke={usable ? "#3b82f6" : "#ef4444"} strokeWidth={r / 4} />
          {corners.map((p, i) => (
            <g key={i} data-corner={i} style={{ cursor: "grab" }} onPointerDown={(e) => { drag.current = i; svgRef.current.setPointerCapture?.(e.pointerId); }}>
              <circle cx={p.x} cy={p.y} r={r * 3} fill="transparent" />
              <circle cx={p.x} cy={p.y} r={r} fill="rgba(255,255,255,0.6)" stroke="#2563eb" strokeWidth={r / 4} />
            </g>
          ))}
        </svg>
      </div>
      <div className="flex justify-center gap-3 p-4">
        <button type="button" className={dark} disabled={busy} onClick={onBack}>Neu aufnehmen</button>
        <button type="button" className={light} disabled={busy || !usable} onClick={() => onAccept(corners)}>{busy ? "Wird bearbeitet …" : "Seite übernehmen"}</button>
      </div>
    </>
  );
}

export default function DocumentScanner({ pageCount, maxPages, onPage, onClose }) {
  const videoRef = React.useRef(null);
  const fileRef = React.useRef(null);
  const [error, setError] = React.useState("");
  const [ready, setReady] = React.useState(false);
  const [outline, setOutline] = React.useState(null);
  const [shot, setShot] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const full = pageCount >= maxPages;

  // The camera runs only while the live picture is shown
  const live = !shot && !full;
  const [restart, setRestart] = React.useState(0);
  React.useEffect(() => {
    if (!live) return undefined;
    let stream = null, timer = 0, stopped = false;
    setReady(false); setOutline(null);
    const look = () => {
      const v = videoRef.current;
      if (v && v.videoWidth) setOutline({ w: v.videoWidth, h: v.videoHeight, corners: findSheet(v, v.videoWidth, v.videoHeight) });
      timer = setTimeout(look, 350);
    };
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera api");
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
        if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = videoRef.current;
        v.srcObject = stream;
        await v.play();
        if (stopped) return;
        setError(""); setReady(true);
        look();
      } catch (e) {
        if (stopped) return;
        console.warn("Camera unavailable:", e);
        setError(cameraError(e));
      }
    })();
    // Phones end the camera when the browser goes to the background
    const onVisible = () => { if (document.visibilityState === "visible" && stream?.getTracks().some((t) => t.readyState === "ended")) setRestart((n) => n + 1); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true; clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [live, restart]);

  React.useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const take = (source, w, h) => {
    const canvas = grab(source, w, h, 3840);
    const corners = findSheet(canvas, canvas.width, canvas.height);
    setShot({ canvas, url: canvas.toDataURL("image/jpeg", 0.85), found: !!corners, corners: corners || defaultCorners(canvas.width, canvas.height) });
  };

  const takeFile = (file) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { take(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(url); };
    img.onerror = () => { setError("Das Foto konnte nicht gelesen werden."); URL.revokeObjectURL(url); };
    img.src = url;
  };

  const accept = (corners) => {
    setBusy(true);
    // Let the button show its state before the calculation blocks the page for a moment
    setTimeout(() => {
      try {
        const page = evenLight(straighten(pixels(shot.canvas), corners));
        const canvas = document.createElement("canvas");
        canvas.width = page.width; canvas.height = page.height;
        canvas.getContext("2d").putImageData(new ImageData(page.data, page.width, page.height), 0, 0);
        onPage(canvas.toDataURL("image/jpeg", 0.82));
        setShot(null);
      } catch (e) {
        console.error("Scan failed:", e);
        setError("Die Seite konnte nicht bearbeitet werden. Bitte nimm sie noch einmal auf.");
        setShot(null);
      }
      setBusy(false);
    }, 30);
  };

  const pages = `${pageCount} ${pageCount === 1 ? "Seite" : "Seiten"}`;
  return createPortal(
    <div data-stacked-dialog role="dialog" aria-modal="true" aria-label="Dokument scannen" className="fixed inset-0 z-[80] bg-black flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="flex items-center justify-between px-4 py-3 text-white text-sm">
        <span role="status">{pages} aufgenommen</span>
        <button type="button" className="px-3 py-2 -mr-2 font-medium" onClick={onClose}>{pageCount ? "Fertig" : "Schließen"}</button>
      </div>
      {shot ? <CropStep shot={shot} busy={busy} onBack={() => setShot(null)} onAccept={accept} /> : (
        <>
          <div className="relative flex-1 min-h-0">
            {full
              ? <p className="text-white text-sm text-center px-6 pt-24">Mehr als {maxPages} Seiten sind nicht möglich.</p>
              : error
                ? <p className="text-white text-sm text-center px-6 pt-24 max-w-md mx-auto" role="alert">{error}</p>
                : <video ref={videoRef} playsInline muted autoPlay className="absolute inset-0 w-full h-full object-contain" />}
            {ready && !error && outline?.corners && (
              <svg viewBox={`0 0 ${outline.w} ${outline.h}`} className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
                <polygon points={outline.corners.map((p) => `${p.x},${p.y}`).join(" ")} fill="rgba(59,130,246,0.18)" stroke="#3b82f6" strokeWidth={Math.max(outline.w, outline.h) / 180} />
              </svg>
            )}
          </div>
          {!full && !error && <p className="text-center text-sm text-white/80 px-4 pt-3">Lege das Blatt auf einen dunklen Untergrund und halte die Kamera gerade darüber.</p>}
          <div className="flex justify-center p-4">
            {full ? null : error
              ? <button type="button" className={light} onClick={() => fileRef.current?.click()}>Mit der Kamera-App aufnehmen</button>
              : <button type="button" className="rounded-full bg-white border-4 border-gray-400 disabled:opacity-40" style={{ width: 72, height: 72 }} disabled={!ready} aria-label="Seite aufnehmen" onClick={() => { const v = videoRef.current; take(v, v.videoWidth, v.videoHeight); }} />}
          </div>
        </>
      )}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) takeFile(f); }} />
    </div>,
    document.body
  );
}
