import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createCampaign, publishCampaign } from "@/lib/api";

const TYPES = ["GAMING", "PODCAST", "COMMENTARY", "IRL", "SPORTS", "OTHER"];

export default function CreateCampaign() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: "", content_type: "GAMING", description: "", clip_guidelines: "",
    bounty_pool: 5000, max_clips_per_editor: 10,
    start_date: new Date().toISOString(),
    end_date: new Date(Date.now() + 14 * 86400e3).toISOString(),
    source_video_urls: [""],
    allowed_platforms: ["YOUTUBE_SHORTS", "TIKTOK", "INSTAGRAM_REELS"],
  });

  const setF = (k, v) => setForm(s => ({ ...s, [k]: v }));
  const setSrc = (i, v) => setForm(s => ({ ...s, source_video_urls: s.source_video_urls.map((x, j) => j === i ? v : x) }));
  const addSrc = () => setForm(s => ({ ...s, source_video_urls: [...s.source_video_urls, ""] }));

  const submit = async (publish = false) => {
    setBusy(true);
    try {
      const payload = { ...form, source_video_urls: form.source_video_urls.filter(Boolean) };
      const c = await createCampaign(payload);
      if (publish) await publishCampaign(c.campaign_id);
      navigate(`/app/campaigns/${c.campaign_id}`);
    } catch (e) {
      alert(e.response?.data?.detail || "Failed");
    } finally { setBusy(false); }
  };

  return (
    <div data-testid="create-campaign">
      <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">CREATE CAMPAIGN · STEP {step} / 4</p>
      <h1 className="font-display text-4xl md:text-5xl font-black mt-1 mb-8">Post a bounty.</h1>

      <div className="flex gap-2 mb-8">
        {[1, 2, 3, 4].map(s => (
          <div key={s} className="flex-1 h-2 rounded-full"
               style={{ background: s <= step ? "#2CFF05" : "#2D2D2D" }} />
        ))}
      </div>

      <div className="oc-card max-w-3xl">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-black">Campaign details</h2>
            <Field label="TITLE"><input value={form.title} onChange={e => setF("title", e.target.value)} className="oc-input" data-testid="f-title" /></Field>
            <Field label="CONTENT TYPE">
              <select value={form.content_type} onChange={e => setF("content_type", e.target.value)} className="oc-input" data-testid="f-type">
                {TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="DESCRIPTION"><textarea rows={4} value={form.description} onChange={e => setF("description", e.target.value)} className="oc-input" data-testid="f-desc" /></Field>
            <Field label="CLIP GUIDELINES"><textarea rows={4} value={form.clip_guidelines} onChange={e => setF("clip_guidelines", e.target.value)} className="oc-input" data-testid="f-guides" /></Field>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-black">Budget & timeline</h2>
            <Field label="BOUNTY POOL (₹)"><input type="number" value={form.bounty_pool} onChange={e => setF("bounty_pool", Number(e.target.value))} className="oc-input" data-testid="f-pool" /></Field>
            <Field label="MAX CLIPS PER EDITOR"><input type="number" value={form.max_clips_per_editor} onChange={e => setF("max_clips_per_editor", Number(e.target.value))} className="oc-input" data-testid="f-maxclips" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="START DATE"><input type="date" value={form.start_date.slice(0, 10)} onChange={e => setF("start_date", new Date(e.target.value).toISOString())} className="oc-input" data-testid="f-start" /></Field>
              <Field label="END DATE"><input type="date" value={form.end_date.slice(0, 10)} onChange={e => setF("end_date", new Date(e.target.value).toISOString())} className="oc-input" data-testid="f-end" /></Field>
            </div>
            <div className="p-3 rounded-lg" style={{ background: "#2CFF05", color: "#000" }}>
              <p className="font-mono text-[10px] tracking-[0.2em]">PLATFORM FEE</p>
              <p className="font-display text-2xl font-black">15% (mocked escrow)</p>
              <p className="text-xs">Editors receive ₹{Math.round(form.bounty_pool * 0.85).toLocaleString()} net of fee.</p>
            </div>
          </div>
        )}
        {step === 3 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-black">Source material</h2>
            <p className="text-sm text-[#2D2D2D]">Paste Google Drive links to source long-form videos. Make sure links are set to "Anyone with the link can view".</p>
            {form.source_video_urls.map((u, i) => (
              <input key={i} value={u} onChange={e => setSrc(i, e.target.value)} placeholder="https://drive.google.com/file/d/..." className="oc-input" data-testid={`f-src-${i}`} />
            ))}
            <button onClick={addSrc} className="oc-btn oc-btn-ghost" data-testid="add-source">+ Add another link</button>
          </div>
        )}
        {step === 4 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-black">Review & publish</h2>
            <div className="grid grid-cols-2 gap-3">
              <Info label="TITLE" value={form.title} />
              <Info label="TYPE" value={form.content_type} />
              <Info label="POOL" value={`₹${form.bounty_pool.toLocaleString()}`} />
              <Info label="MAX CLIPS/EDITOR" value={form.max_clips_per_editor} />
              <Info label="START" value={form.start_date.slice(0, 10)} />
              <Info label="END" value={form.end_date.slice(0, 10)} />
            </div>
            <p className="text-sm text-[#2D2D2D]">Publishing funds the escrow (mocked) and opens the campaign to editors immediately.</p>
          </div>
        )}
      </div>

      <div className="mt-6 flex gap-3 max-w-3xl">
        {step > 1 && <button onClick={() => setStep(step - 1)} className="oc-btn oc-btn-ghost" data-testid="prev-step">Back</button>}
        {step < 4 && <button onClick={() => setStep(step + 1)} className="oc-btn oc-btn-primary" data-testid="next-step">Continue</button>}
        {step === 4 && <>
          <button onClick={() => submit(false)} disabled={busy} className="oc-btn oc-btn-ghost" data-testid="save-draft">Save as draft</button>
          <button onClick={() => submit(true)} disabled={busy} className="oc-btn oc-btn-primary" data-testid="publish-now">{busy ? "Publishing…" : "Publish & fund escrow"}</button>
        </>}
      </div>

      <style>{`.oc-input{width:100%;padding:.75rem 1rem;border:2px solid #000;border-radius:.5rem;font-family:'IBM Plex Sans';font-size:.95rem;background:#fff;}`}</style>
    </div>
  );
}

const Field = ({ label, children }) => (
  <label className="block">
    <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">{label}</span>
    <div className="mt-1">{children}</div>
  </label>
);
const Info = ({ label, value }) => (
  <div className="border-2 border-black p-3 rounded-lg">
    <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">{label}</p>
    <p className="font-display font-black text-lg mt-1">{String(value || "—")}</p>
  </div>
);
