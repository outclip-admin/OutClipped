import React, { useState } from "react";
import { API_BASE, addFeaturedClip, uploadFile } from "@/lib/api";
import { TH, CLIP_PLATFORMS } from "./profileUtils";

const Field = ({ t, label, children }) => (
  <label className="block">
    <span className={`font-mono text-[10px] tracking-[0.2em] ${t.textHint}`}>{label}</span>
    <div className="mt-1">{children}</div>
  </label>
);

export const AddFeaturedClipModal = ({ theme, onClose, onDone }) => {
  const t = TH.light;
  const [form, setForm] = useState({
    title: "", platform: "YOUTUBE_SHORTS", views: 0, ocv: 0.0, video_url: "", thumbnail_url: "",
  });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!form.title) return;
    setBusy(true);
    try {
      let thumbnail_url = form.thumbnail_url;
      if (file) {
        const up = await uploadFile(file);
        thumbnail_url = `${API_BASE}/files/${up.path}`;
      }
      await addFeaturedClip({
        title: form.title, platform: form.platform,
        video_url: form.video_url || null, thumbnail_url: thumbnail_url || null,
      });
      onDone();
    } catch (e) { alert(e.response?.data?.detail || "Failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="add-clip-modal">
      <div className={`${t.card} w-full max-w-lg max-h-[90vh] overflow-y-auto`}>
        <h2 className={`font-display text-2xl font-black ${t.textPri} mb-4`}>Add featured clip</h2>
        <div className="space-y-3">
          <Field t={t} label="CLIP TITLE">
            <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className={t.inputBase} data-testid="add-title" />
          </Field>
          <Field t={t} label="PLATFORM">
            <select value={form.platform} onChange={e => setForm({ ...form, platform: e.target.value })} className={t.inputBase} data-testid="add-platform">
              {CLIP_PLATFORMS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </Field>
          <Field t={t} label="VIDEO URL (optional)">
            <input value={form.video_url} onChange={e => setForm({ ...form, video_url: e.target.value })}
              placeholder="https://youtube.com/shorts/..." className={t.inputBase} data-testid="add-url" />
          </Field>
          <Field t={t} label="THUMBNAIL UPLOAD (optional)">
            <input type="file" accept="image/*" onChange={e => setFile(e.target.files[0])}
              className={t.inputBase} data-testid="add-thumbnail" />
          </Field>
        </div>
        <div className="mt-5 flex gap-3 justify-end">
          <button onClick={onClose} className={`font-mono text-xs ${t.textHint}`} data-testid="cancel-add">CANCEL</button>
          <button onClick={submit} disabled={busy || !form.title} className="oc-btn oc-btn-primary" data-testid="save-add">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AddFeaturedClipModal;
