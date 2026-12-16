// The drawing box for a signature: pointer events, so a finger on a phone and
// a mouse both work. Resizing clears it (the canvas is redrawn at the new size).
export function signaturePad(canvas) {
  const ctx = canvas.getContext("2d");
  let points = 0;
  let drawing = false;
  function fit() {
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.2; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111";
    points = 0;
  }
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.style.touchAction = "none";  // the finger draws instead of scrolling the page
  canvas.addEventListener("pointerdown", (e) => {
    drawing = true; canvas.setPointerCapture(e.pointerId);
    ctx.beginPath(); ctx.moveTo(...at(e));
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    ctx.lineTo(...at(e)); ctx.stroke(); points++;
  });
  const stop = () => { drawing = false; };
  canvas.addEventListener("pointerup", stop);
  canvas.addEventListener("pointercancel", stop);
  // Refit only while empty: turning a phone or a scrollbar appearing must not
  // wipe a signature (it just scales with the box until the next try).
  new ResizeObserver(() => { if (points === 0) fit(); }).observe(canvas);
  fit();
  return {
    isEmpty: () => points < 8,  // a dot or a slip is not a signature
    clear: fit,
    toBlob: () => new Promise((resolve) => canvas.toBlob(resolve, "image/png")),
  };
}
