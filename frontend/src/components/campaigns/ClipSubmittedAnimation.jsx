import React, { useEffect } from "react";

const css = `
.cs{display:flex;flex-direction:column;align-items:center;gap:14px;padding:32px 24px;text-align:center;color:#F4EFE4;font-family:Inter,system-ui,sans-serif}
.cs svg{width:120px;height:120px;overflow:visible}
.cs .frame{fill:none;stroke:#F4EFE4;stroke-width:4;transform-origin:60px 60px;animation:cs-in .35s cubic-bezier(.2,1.4,.4,1) both}
.cs .dot{transform-origin:60px 60px;animation:cs-pop .3s .35s cubic-bezier(.2,1.6,.4,1) both}
.cs .tick{fill:none;stroke:#0B0B0C;stroke-width:7;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:60;stroke-dashoffset:60;animation:cs-draw .3s .6s ease-out forwards}
.cs h3{margin:0;font-size:22px;font-weight:700;animation:cs-up .3s .7s ease-out both}
.cs p{margin:0;color:#A8A399;font-size:14px;animation:cs-up .3s .8s ease-out both}
@keyframes cs-in{from{opacity:0;transform:translateY(24px) scale(.8)}}
@keyframes cs-pop{from{opacity:0;transform:scale(0)}}
@keyframes cs-draw{to{stroke-dashoffset:0}}
@keyframes cs-up{from{opacity:0;transform:translateY(8px)}}
@media (prefers-reduced-motion:reduce){.cs *{animation-duration:1ms!important;animation-delay:0s!important}}
`;

let ctx;

// Call inside the submit click so the browser allows audio later.
export function primeSound() {
  if (typeof window === "undefined") return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = ctx || new AC();
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
}

function playChime() {
  if (!ctx || ctx.state !== "running") return;
  // two rising notes, the second lands as the tick finishes
  [[659.25, 0.6], [987.77, 0.72]].forEach(([freq, delay]) => {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.18, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.45);
  });
}

export function ClipSubmitted({ accent = "#C6F432", sound = true }) {
  useEffect(() => {
    if (!sound) return;
    const id = setTimeout(() => {
      playChime();
    }, 0);
    return () => clearTimeout(id);
  }, [sound]);

  return (
    <div className="cs" role="status" data-testid="clip-submitted-animation">
      <style>{css}</style>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <rect className="frame" x="28" y="8" width="64" height="104" rx="12" />
        <g className="dot">
          <circle cx="60" cy="60" r="26" fill={accent} />
        </g>
        <path className="tick" d="M48 61l9 9 17-19" />
      </svg>
      <h3>Clip submitted</h3>
      <p>We&rsquo;ll check it before views count.</p>
    </div>
  );
}

export default ClipSubmitted;
