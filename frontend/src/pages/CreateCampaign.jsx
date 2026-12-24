import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { createCampaign, publishCampaign, updateCampaign, getCampaign } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Check, Info, FileText, FolderOpen, IndianRupee, AlertTriangle } from "lucide-react";

const TYPES = ["GAMING", "PODCAST", "COMMENTARY", "IRL", "SPORTS", "EDUCATION", "OTHER"];
const STEPS = [
  { id: 1, label: "Campaign Info",  icon: Info },
  { id: 2, label: "Campaign Brief", icon: FileText },
  { id: 3, label: "Assets",         icon: FolderOpen },
  { id: 4, label: "Funding",        icon: IndianRupee },
];
const MIN_DAYS = 7;          // editor-protected window
const EARLY_PENALTY = 20;    // %

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export default function CreateCampaign() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, refresh } = useAuth();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [utr, setUtr] = useState("");

  const queryParams = new URLSearchParams(location.search);
  const editId = queryParams.get("edit");

  const [submittedAttempt, setSubmittedAttempt] = useState(false);

  const [form, setForm] = useState({
    // step 1
    title: "", content_type: "", description: "",
    allowed_platforms: ["YOUTUBE_SHORTS"],
    // step 2 - brief
    brief: {
      objective: "", target_audience: "", content_style: "",
      topics_focus: "", topics_avoid: "",
      hook_style: "", length_guidelines: "", caption_guidelines: "",
      video_type: "",
    },
    // step 3 - assets
    assets: {
      drive_links: "", raw_footage: "", logos: "", brand_assets: "", notes: "",
    },
    // step 4 - funding
    bounty_pool: 10000,
    max_clips_per_editor: 10,
    start_date: "",
    end_date: "",
    editor_pool_pct: 60,
    performance_pool_pct: 30,
    bonus_pool_pct: 10,
    min_duration_days: MIN_DAYS,
    early_close_penalty_pct: EARLY_PENALTY,
    clip_guidelines: "",
    source_video_urls: [],
  });

  const isTitleValid = Boolean(form.title && form.title.trim());
  const isCategoryValid = Boolean(form.content_type && form.content_type.trim());
  const isStep1Valid = isTitleValid && isCategoryValid;

  useEffect(() => {
    if (editId) {
      getCampaign(editId)
        .then((res) => {
          setForm({
            title: res.title || "",
            content_type: res.content_type || "",
            description: res.description || "",
            allowed_platforms:
              Array.isArray(res.allowed_platforms) && res.allowed_platforms.length > 0
                ? res.allowed_platforms
                : ["YOUTUBE_SHORTS"],
            brief: res.brief || {
              objective: "", target_audience: "", content_style: "",
              topics_focus: "", topics_avoid: "",
              hook_style: "", length_guidelines: "", caption_guidelines: "",
              video_type: "",
            },
            assets: res.assets || {
              drive_links: res.assets?.drive_links || (res.source_video_urls ? res.source_video_urls.join("\n") : ""),
              raw_footage: "", logos: "", brand_assets: "", notes: "",
            },
            bounty_pool: res.bounty_pool || 10000,
            max_clips_per_editor: res.max_clips_per_editor || 10,
            start_date: res.start_date || "",
            end_date: res.end_date || "",
            editor_pool_pct: res.editor_pool_pct || 60,
            performance_pool_pct: res.performance_pool_pct || 30,
            bonus_pool_pct: res.bonus_pool_pct || 10,
            min_duration_days: res.min_duration_days || MIN_DAYS,
            early_close_penalty_pct: res.early_close_penalty_pct || EARLY_PENALTY,
            clip_guidelines: res.clip_guidelines || "",
            source_video_urls: res.source_video_urls || [],
          });
        })
        .catch((err) => {
          console.error(err);
          alert("Failed to load campaign draft for editing.");
        });
    }
  }, [editId]);

  const setF  = (k, v) => setForm(s => ({ ...s, [k]: v }));
  const setB  = (k, v) => setForm(s => ({ ...s, brief:  { ...s.brief,  [k]: v } }));
  const setA  = (k, v) => setForm(s => ({ ...s, assets: { ...s.assets, [k]: v } }));
  const togglePlatform = (platformKey) => {
    setForm((s) => {
      const current = Array.isArray(s.allowed_platforms) && s.allowed_platforms.length > 0
        ? s.allowed_platforms
        : ["YOUTUBE_SHORTS"];
      if (current.includes(platformKey)) {
        if (current.length <= 1) return s;
        return { ...s, allowed_platforms: current.filter((p) => p !== platformKey) };
      }
      return { ...s, allowed_platforms: [...current, platformKey] };
    });
  };

  const submit = async (publish) => {
    if (!isStep1Valid) {
      setSubmittedAttempt(true);
      setStep(1);
      return;
    }
    setBusy(true);
    try {
      const drive_links = (form.assets.drive_links || "")
        .split(/[\n,]/).map(s => s.trim()).filter(Boolean);
      const payload = {
        ...form,
        clip_guidelines: form.brief.caption_guidelines || form.clip_guidelines,
        source_video_urls: drive_links,
      };
      let c;
      if (editId) {
        c = await updateCampaign(editId, payload);
      } else {
        c = await createCampaign(payload);
      }
      await refresh();
      if (publish) {
        navigate(`/app/campaigns/${c.campaign_id}/funding`);
      } else {
        navigate(`/app/campaigns/${c.campaign_id}`);
      }
    } catch (e) {
      alert(e.response?.data?.detail || "Failed");
    } finally { setBusy(false); }
  };

  const PLATFORM_FEE_RATE = 0.15; // 15% platform fee added on top
  const fee = (form.bounty_pool || 0) * PLATFORM_FEE_RATE;
  const totalPayable = (form.bounty_pool || 0) + fee;
  // Per-campaign OCV value: bounty_pool / target_ocv (target_ocv = bounty_pool * 10)
  const ocvRate = (form.bounty_pool || 0) > 0 ? 1 / 10 : null; // ₹ per OCV for this campaign
  const canPublish = true;

  return (
    <div data-testid="create-campaign">
      <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">NEW CAMPAIGN</p>
      <h1 className="font-display text-4xl md:text-5xl font-black mt-1 mb-6 sm:mb-8">Post a bounty.</h1>

      {/* stepper */}
      <div className="flex items-center gap-2 mb-6 sm:mb-8 max-w-4xl overflow-x-auto">
        {STEPS.map((s, i) => (
          <React.Fragment key={s.id}>
            <button onClick={() => {
                      if (s.id < step) {
                        setStep(s.id);
                      } else if (!isStep1Valid) {
                        setSubmittedAttempt(true);
                      } else {
                        setStep(s.id);
                      }
                    }}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-full border-2 border-black flex-shrink-0
                                ${step === s.id ? "bg-[#2CFF05] text-black" : step > s.id ? "bg-black text-white" : "bg-white text-[#2D2D2D]"}`}
                    data-testid={`step-${s.id}`}>
              {step > s.id ? <Check size={14} /> : <s.icon size={14} />}
              <span className="font-mono text-[10px] tracking-[0.2em] font-bold">{s.label.toUpperCase()}</span>
            </button>
            {i < STEPS.length - 1 && <div className={`flex-1 h-0.5 min-w-[20px] ${step > s.id ? "bg-black" : "bg-[#E0E0E0]"}`} />}
          </React.Fragment>
        ))}
      </div>

      <div className="oc-card max-w-4xl">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-black">Campaign information</h2>
            <Field label="CAMPAIGN NAME">
              <input
                value={form.title}
                onChange={e => setF("title", e.target.value)}
                className={`oc-input ${submittedAttempt && !isTitleValid ? "border-red-600 focus:border-red-600" : ""}`}
                data-testid="f-title"
                placeholder="e.g. Creator Clip Challenge"
              />
              {submittedAttempt && !isTitleValid && (
                <p className="font-mono text-[11px] text-red-600 font-bold mt-1" data-testid="err-title">
                  Campaign Name is required.
                </p>
              )}
            </Field>
            <Field label="CONTENT CATEGORY">
              <select
                value={form.content_type}
                onChange={e => setF("content_type", e.target.value)}
                className={`oc-input ${submittedAttempt && !isCategoryValid ? "border-red-600 focus:border-red-600" : ""}`}
                data-testid="f-type"
              >
                <option value="">Select a category...</option>
                {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              {submittedAttempt && !isCategoryValid && (
                <p className="font-mono text-[11px] text-red-600 font-bold mt-1" data-testid="err-type">
                  Content Category is required.
                </p>
              )}
            </Field>
            <Field label="ALLOWED SUBMISSION PLATFORMS">
              <div className="grid sm:grid-cols-2 gap-3" data-testid="allowed-platforms-picker">
                {[
                  { key: "YOUTUBE_SHORTS", label: "YouTube Shorts", desc: "Public Shorts from verified channels" },
                  { key: "INSTAGRAM_REELS", label: "Instagram Reels", desc: "Reels from connected Creator/Business accounts" },
                ].map((opt) => {
                  const selected = (form.allowed_platforms || ["YOUTUBE_SHORTS"]).includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => togglePlatform(opt.key)}
                      className={`text-left p-3 rounded-lg border-2 border-black transition-all ${
                        selected ? "bg-[#2CFF05]/20 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]" : "bg-white hover:bg-[#F8F8F8]"
                      }`}
                      data-testid={`toggle-platform-${opt.key}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-black text-sm">{opt.label}</span>
                        <span
                          className={`w-5 h-5 rounded border-2 border-black flex items-center justify-center ${
                            selected ? "bg-black text-[#2CFF05]" : "bg-white"
                          }`}
                        >
                          {selected && <Check size={12} strokeWidth={3} />}
                        </span>
                      </div>
                      <p className="text-xs text-[#2D2D2D] mt-1">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
              <p className="font-mono text-[10px] text-[#2D2D2D] mt-1.5">
                Select at least one platform. Existing campaigns default to YouTube Shorts only.
              </p>
            </Field>
            <Field label="CAMPAIGN DESCRIPTION">
              <textarea rows={5} value={form.description} onChange={e => setF("description", e.target.value)}
                        placeholder="What's this campaign about? Who's the creator? Why now?"
                        className="oc-input" data-testid="f-desc" />
            </Field>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-black">Campaign brief</h2>
            <p className="text-sm text-[#2D2D2D]">Your SOPs — visible publicly to every participating editor.</p>
            <Field label="OBJECTIVE">
              <input value={form.brief.objective} onChange={e => setB("objective", e.target.value)}
                     placeholder="What outcome do you want? e.g. drive 10M views to the main channel." className="oc-input" data-testid="b-obj" />
            </Field>
            <div className="grid md:grid-cols-2 gap-3">
              <Field label="TARGET AUDIENCE"><input value={form.brief.target_audience} onChange={e => setB("target_audience", e.target.value)} placeholder="18-28, gaming, NA/EU" className="oc-input" data-testid="b-aud" /></Field>
              <Field label="CONTENT STYLE"><input value={form.brief.content_style} onChange={e => setB("content_style", e.target.value)} placeholder="Fast-cut, meme-y, podcast hooks" className="oc-input" data-testid="b-style" /></Field>
            </div>
            <div className="grid md:grid-cols-2 gap-3">
              <Field label="TOPICS TO FOCUS ON"><textarea rows={3} value={form.brief.topics_focus} onChange={e => setB("topics_focus", e.target.value)} className="oc-input" data-testid="b-focus" /></Field>
              <Field label="TOPICS TO AVOID"><textarea rows={3} value={form.brief.topics_avoid} onChange={e => setB("topics_avoid", e.target.value)} className="oc-input" data-testid="b-avoid" /></Field>
            </div>
            <div className="grid md:grid-cols-3 gap-3">
              <Field label="HOOK STYLE"><input value={form.brief.hook_style} onChange={e => setB("hook_style", e.target.value)} placeholder="Pattern interrupt, payoff promise…" className="oc-input" data-testid="b-hook" /></Field>
              <Field label="CLIP LENGTH"><input value={form.brief.length_guidelines} onChange={e => setB("length_guidelines", e.target.value)} placeholder="30-60s ideal" className="oc-input" data-testid="b-len" /></Field>
              <Field label="CAPTION GUIDELINES"><input value={form.brief.caption_guidelines} onChange={e => setB("caption_guidelines", e.target.value)} placeholder="Bold, centered, 2-line max" className="oc-input" data-testid="b-cap" /></Field>
            </div>
            <Field label="WHAT TYPE OF VIDEOS DO YOU WANT DISTRIBUTED?">
              <textarea rows={4} value={form.brief.video_type} onChange={e => setB("video_type", e.target.value)}
                        placeholder="what type of videos do you want to be distributed…"
                        className="oc-input" data-testid="b-videotype" />
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-black">Assets</h2>
            <p className="text-sm text-[#2D2D2D]">Make sure all Drive links are set to "Anyone with the link can view".</p>
            <Field label="GOOGLE DRIVE LINKS (one per line or comma-separated)">
              <textarea rows={3} value={form.assets.drive_links} onChange={e => setA("drive_links", e.target.value)}
                        placeholder="https://drive.google.com/file/d/…" className="oc-input" data-testid="a-drive" />
            </Field>
            <Field label="RAW FOOTAGE NOTES"><textarea rows={2} value={form.assets.raw_footage} onChange={e => setA("raw_footage", e.target.value)} className="oc-input" data-testid="a-raw" /></Field>
            <div className="grid md:grid-cols-2 gap-3">
              <Field label="LOGOS (links)"><input value={form.assets.logos} onChange={e => setA("logos", e.target.value)} className="oc-input" data-testid="a-logos" /></Field>
              <Field label="BRAND ASSETS (links)"><input value={form.assets.brand_assets} onChange={e => setA("brand_assets", e.target.value)} className="oc-input" data-testid="a-brand" /></Field>
            </div>
            <Field label="ADDITIONAL NOTES"><textarea rows={3} value={form.assets.notes} onChange={e => setA("notes", e.target.value)} className="oc-input" data-testid="a-notes" /></Field>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h2 className="font-display text-2xl font-black">Funding</h2>

            <div className="grid md:grid-cols-2 gap-3">
              <Field label="CAMPAIGN BUDGET (₹)">
                <input type="number" value={form.bounty_pool} onChange={e => setF("bounty_pool", Number(e.target.value))} className="oc-input" data-testid="f-pool" />
              </Field>
              <Field label="DAILY SUBMISSION LIMIT">
                <input type="text" value="10 Clips / Day" disabled className="oc-input bg-[#F3F3F3] text-[#888888] cursor-not-allowed" data-testid="f-maxclips" />
              </Field>
            </div>

            {/* Fund split */}
            <div className="grid md:grid-cols-3 gap-3" data-testid="fund-split">
              <Pill label="CAMPAIGN AMOUNT" value={`₹${fmt(form.bounty_pool)}`} bg="#000" fg="#fff" />
              <Pill label="PLATFORM SERVICE FEE (15%)" value={`₹${fmt(fee)}`} bg="#2D2D2D" fg="#fff" />
              <Pill label="TOTAL PAYABLE" value={`₹${fmt(totalPayable)}`} bg="#2CFF05" fg="#000" />
            </div>

            <div className="p-4 border-2 border-black rounded-lg bg-[#F8F8F8] space-y-4">
              <div>
                <p className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D] uppercase font-bold">Campaign Checkout & Payment</p>
                <p className="text-sm text-[#2D2D2D] mt-2">
                  Upon proceeding, you will check out and pay the total campaign fee.
                </p>
                <p className="text-sm text-[#2D2D2D] mt-1 font-bold">
                  India payments use UPI/Bank transfers. International campaigns are handled manually.
                </p>
              </div>
              {form.bounty_pool < 1000 && (
                <p className="font-mono text-[11px] text-red-600 font-bold mt-2">
                  Campaign budget must be at least ₹1,000.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="mt-6 flex gap-3 max-w-4xl">
        {step > 1 && <button onClick={() => setStep(step - 1)} className="oc-btn oc-btn-ghost" data-testid="prev-step">Back</button>}
        {step < 4 && (
          <button
            onClick={() => {
              if (step === 1 && !isStep1Valid) {
                setSubmittedAttempt(true);
                return;
              }
              setStep(step + 1);
            }}
            className="oc-btn oc-btn-primary"
            data-testid="next-step"
          >
            Continue →
          </button>
        )}
        {step === 4 && (
          <>
            <button onClick={() => submit(false)} disabled={busy || !isStep1Valid || form.bounty_pool < 1000} className="oc-btn oc-btn-ghost" data-testid="save-draft">Save as draft</button>
            <button onClick={() => submit(true)} disabled={busy || !isStep1Valid || form.bounty_pool < 1000} className="oc-btn oc-btn-primary" data-testid="publish-now">
              {busy ? "Proceeding…" : "Pay & Publish"}
            </button>
          </>
        )}
      </div>

      <style>{`
.oc-input{
  width:100%;
  padding:.7rem 1rem;
  border:2px solid #000;
  border-radius:.5rem;
  font-family:'IBM Plex Sans';
  font-size:.9rem;
  background:#fff;
  color:#000 !important;
  -webkit-text-fill-color:#000 !important;
  caret-color:#000;
}

.oc-input:focus{
  outline:none;
  border-color:#BF00FF;
}
`}</style>
    </div>
  );
}

const Field = ({ label, children }) => (
  <label className="block">
    <span className="font-mono text-[10px] tracking-[0.2em] text-[#2D2D2D]">{label}</span>
    <div className="mt-1.5">{children}</div>
  </label>
);

const Pill = ({ label, value, bg, fg, border }) => (
  <div className="p-3 rounded-lg" style={{ background: bg, color: fg, border: border ? "2px solid #000" : "none" }}>
    <p className="font-mono text-[9px] tracking-[0.15em] opacity-80">{label}</p>
    <p className="font-display text-lg font-black mt-1 leading-tight">{value}</p>
  </div>
);
