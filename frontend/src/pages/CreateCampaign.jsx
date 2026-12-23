import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { createCampaign, updateCampaign, getCampaign } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Check, Info, FileText, FolderOpen, IndianRupee } from "lucide-react";

const TYPES = ["GAMING", "PODCAST", "COMMENTARY", "IRL", "SPORTS", "EDUCATION", "OTHER"];
const STEPS = [
  { id: 1, label: "Campaign Info", icon: Info },
  { id: 2, label: "Campaign Brief", icon: FileText },
  { id: 3, label: "Assets", icon: FolderOpen },
  { id: 4, label: "Funding", icon: IndianRupee },
];
const MIN_DAYS = 7;          // editor-protected window
const EARLY_PENALTY = 20;    // %

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export default function CreateCampaign() {
  const navigate = useNavigate();
  const location = useLocation();
  const { refresh } = useAuth();
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);

  const queryParams = new URLSearchParams(location.search);
  const editId = queryParams.get("edit");

  const [submittedAttempt, setSubmittedAttempt] = useState(false);

  const [form, setForm] = useState({
    // step 1
    title: "", content_type: "", description: "",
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

  const setF = (k, v) => setForm((s) => ({ ...s, [k]: v }));
  const setB = (k, v) => setForm((s) => ({ ...s, brief: { ...s.brief, [k]: v } }));
  const setA = (k, v) => setForm((s) => ({ ...s, assets: { ...s.assets, [k]: v } }));

  const submit = async (publish) => {
    if (!isStep1Valid) {
      setSubmittedAttempt(true);
      setStep(1);
      return;
    }
    setBusy(true);
    try {
      const drive_links = (form.assets.drive_links || "")
        .split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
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
    } finally {
      setBusy(false);
    }
  };

  const PLATFORM_FEE_RATE = 0.15; // 15% platform fee added on top
  const fee = (form.bounty_pool || 0) * PLATFORM_FEE_RATE;
  const totalPayable = (form.bounty_pool || 0) + fee;

  return (
    <div data-testid="create-campaign">
      <header className="mb-6">
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--text)]">
          {editId ? "Edit campaign" : "Create campaign"}
        </h1>
        <p className="text-[13.5px] text-[var(--muted)] mt-1">
          Configure your campaign details, editor brief, assets, and budget.
        </p>
      </header>

      {/* Stepper */}
      <div className="flex items-center gap-2 mb-6 max-w-3xl overflow-x-auto pb-1">
        {STEPS.map((s, i) => {
          const isActive = step === s.id;
          const isCompleted = step > s.id;
          return (
            <React.Fragment key={s.id}>
              <button
                type="button"
                onClick={() => {
                  if (s.id < step) {
                    setStep(s.id);
                  } else if (!isStep1Valid) {
                    setSubmittedAttempt(true);
                  } else {
                    setStep(s.id);
                  }
                }}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-[10px] border flex-shrink-0 text-[12.5px] font-medium transition-colors ${
                  isActive
                    ? "bg-[var(--accent-soft)] text-[var(--text)] border-[var(--accent-mid)] font-semibold"
                    : isCompleted
                    ? "bg-[var(--card)] text-[var(--text)] border-[var(--border)]"
                    : "bg-transparent text-[var(--muted)] border-[var(--border)] hover:text-[var(--text)]"
                }`}
                data-testid={`step-${s.id}`}
              >
                {isCompleted ? (
                  <Check size={14} style={{ color: "var(--accent)" }} strokeWidth={2.5} />
                ) : (
                  <s.icon size={14} style={{ color: isActive ? "var(--accent)" : "var(--muted)" }} />
                )}
                <span>{s.label}</span>
              </button>
              {i < STEPS.length - 1 && (
                <div
                  className="flex-1 h-px min-w-[16px]"
                  style={{ background: isCompleted ? "var(--accent-mid)" : "var(--border)" }}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Form Card */}
      <div className="cp-card p-6 sm:p-7 max-w-3xl">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-[17px] font-bold text-[var(--text)]">Campaign information</h2>
            <Field label="Campaign name">
              <input
                value={form.title}
                onChange={(e) => setF("title", e.target.value)}
                className={`cp-input ${submittedAttempt && !isTitleValid ? "!border-red-500" : ""}`}
                data-testid="f-title"
                placeholder="e.g. Creator Clip Challenge"
              />
              {submittedAttempt && !isTitleValid && (
                <p className="text-[12px] text-red-400 font-medium mt-1" data-testid="err-title">
                  Campaign Name is required.
                </p>
              )}
            </Field>
            <Field label="Content category">
              <select
                value={form.content_type}
                onChange={(e) => setF("content_type", e.target.value)}
                className={`cp-input ${submittedAttempt && !isCategoryValid ? "!border-red-500" : ""}`}
                data-testid="f-type"
              >
                <option value="">Select a category...</option>
                {TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              {submittedAttempt && !isCategoryValid && (
                <p className="text-[12px] text-red-400 font-medium mt-1" data-testid="err-type">
                  Content Category is required.
                </p>
              )}
            </Field>
            <Field label="Campaign description">
              <textarea
                rows={5}
                value={form.description}
                onChange={(e) => setF("description", e.target.value)}
                placeholder="What's this campaign about? Who's the creator? Why now?"
                className="cp-input"
                data-testid="f-desc"
              />
            </Field>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-[17px] font-bold text-[var(--text)]">Campaign brief</h2>
              <p className="text-[13px] text-[var(--muted)] mt-0.5">
                Your SOPs — visible to every participating editor.
              </p>
            </div>
            <Field label="Objective">
              <input
                value={form.brief.objective}
                onChange={(e) => setB("objective", e.target.value)}
                placeholder="What outcome do you want? e.g. drive 10M views to the main channel."
                className="cp-input"
                data-testid="b-obj"
              />
            </Field>
            <div className="grid md:grid-cols-2 gap-3.5">
              <Field label="Target audience">
                <input
                  value={form.brief.target_audience}
                  onChange={(e) => setB("target_audience", e.target.value)}
                  placeholder="18-28, gaming, NA/EU"
                  className="cp-input"
                  data-testid="b-aud"
                />
              </Field>
              <Field label="Content style">
                <input
                  value={form.brief.content_style}
                  onChange={(e) => setB("content_style", e.target.value)}
                  placeholder="Fast-cut, meme-y, podcast hooks"
                  className="cp-input"
                  data-testid="b-style"
                />
              </Field>
            </div>
            <div className="grid md:grid-cols-2 gap-3.5">
              <Field label="Topics to focus on">
                <textarea
                  rows={3}
                  value={form.brief.topics_focus}
                  onChange={(e) => setB("topics_focus", e.target.value)}
                  className="cp-input"
                  data-testid="b-focus"
                />
              </Field>
              <Field label="Topics to avoid">
                <textarea
                  rows={3}
                  value={form.brief.topics_avoid}
                  onChange={(e) => setB("topics_avoid", e.target.value)}
                  className="cp-input"
                  data-testid="b-avoid"
                />
              </Field>
            </div>
            <div className="grid md:grid-cols-3 gap-3.5">
              <Field label="Hook style">
                <input
                  value={form.brief.hook_style}
                  onChange={(e) => setB("hook_style", e.target.value)}
                  placeholder="Pattern interrupt, payoff promise…"
                  className="cp-input"
                  data-testid="b-hook"
                />
              </Field>
              <Field label="Clip length">
                <input
                  value={form.brief.length_guidelines}
                  onChange={(e) => setB("length_guidelines", e.target.value)}
                  placeholder="30-60s ideal"
                  className="cp-input"
                  data-testid="b-len"
                />
              </Field>
              <Field label="Caption guidelines">
                <input
                  value={form.brief.caption_guidelines}
                  onChange={(e) => setB("caption_guidelines", e.target.value)}
                  placeholder="Bold, centered, 2-line max"
                  className="cp-input"
                  data-testid="b-cap"
                />
              </Field>
            </div>
            <Field label="What type of videos do you want distributed?">
              <textarea
                rows={4}
                value={form.brief.video_type}
                onChange={(e) => setB("video_type", e.target.value)}
                placeholder="Describe the type of videos you want distributed…"
                className="cp-input"
                data-testid="b-videotype"
              />
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-[17px] font-bold text-[var(--text)]">Assets</h2>
              <p className="text-[13px] text-[var(--muted)] mt-0.5">
                Make sure all Drive links are set to "Anyone with the link can view".
              </p>
            </div>
            <Field label="Google Drive links (one per line or comma-separated)">
              <textarea
                rows={3}
                value={form.assets.drive_links}
                onChange={(e) => setA("drive_links", e.target.value)}
                placeholder="https://drive.google.com/file/d/…"
                className="cp-input"
                data-testid="a-drive"
              />
            </Field>
            <Field label="Raw footage notes">
              <textarea
                rows={2}
                value={form.assets.raw_footage}
                onChange={(e) => setA("raw_footage", e.target.value)}
                className="cp-input"
                data-testid="a-raw"
              />
            </Field>
            <div className="grid md:grid-cols-2 gap-3.5">
              <Field label="Logos (links)">
                <input
                  value={form.assets.logos}
                  onChange={(e) => setA("logos", e.target.value)}
                  className="cp-input"
                  data-testid="a-logos"
                />
              </Field>
              <Field label="Brand assets (links)">
                <input
                  value={form.assets.brand_assets}
                  onChange={(e) => setA("brand_assets", e.target.value)}
                  className="cp-input"
                  data-testid="a-brand"
                />
              </Field>
            </div>
            <Field label="Additional notes">
              <textarea
                rows={3}
                value={form.assets.notes}
                onChange={(e) => setA("notes", e.target.value)}
                className="cp-input"
                data-testid="a-notes"
              />
            </Field>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <h2 className="text-[17px] font-bold text-[var(--text)]">Funding</h2>

            <div className="grid md:grid-cols-2 gap-3.5">
              <Field label="Campaign budget (₹)">
                <input
                  type="number"
                  value={form.bounty_pool}
                  onChange={(e) => setF("bounty_pool", Number(e.target.value))}
                  className="cp-input"
                  data-testid="f-pool"
                />
              </Field>
              <Field label="Daily submission limit">
                <input
                  type="text"
                  value="10 Clips / Day"
                  disabled
                  className="cp-input"
                  data-testid="f-maxclips"
                />
              </Field>
            </div>

            {/* Fund split */}
            <div className="grid md:grid-cols-3 gap-3" data-testid="fund-split">
              <Pill label="Campaign amount" value={`₹${fmt(form.bounty_pool)}`} />
              <Pill label="Platform service fee (15%)" value={`₹${fmt(fee)}`} />
              <Pill label="Total payable" value={`₹${fmt(totalPayable)}`} highlighted />
            </div>

            <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] space-y-1.5">
              <p className="text-[12px] font-semibold text-[var(--text)]">
                Campaign checkout &amp; payment
              </p>
              <p className="text-[13px] text-[var(--muted)]">
                Upon proceeding, you will check out and pay the total campaign fee.
              </p>
              <p className="text-[13px] text-[var(--text)] font-medium">
                India payments use UPI / Razorpay checkout. International campaigns are handled manually.
              </p>
              {form.bounty_pool < 1000 && (
                <p className="text-[12px] text-red-400 font-medium pt-1">
                  Campaign budget must be at least ₹1,000.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="mt-5 flex items-center gap-3 max-w-3xl flex-wrap">
        {step > 1 && (
          <button
            type="button"
            onClick={() => setStep(step - 1)}
            className="cp-btn-ghost"
            data-testid="prev-step"
          >
            Back
          </button>
        )}
        {step < 4 && (
          <button
            type="button"
            onClick={() => {
              if (step === 1 && !isStep1Valid) {
                setSubmittedAttempt(true);
                return;
              }
              setStep(step + 1);
            }}
            className="cp-btn-primary"
            data-testid="next-step"
          >
            Continue →
          </button>
        )}
        {step === 4 && (
          <>
            <button
              type="button"
              onClick={() => submit(false)}
              disabled={busy || !isStep1Valid || form.bounty_pool < 1000}
              className="cp-btn-ghost"
              data-testid="save-draft"
            >
              Save as draft
            </button>
            <button
              type="button"
              onClick={() => submit(true)}
              disabled={busy || !isStep1Valid || form.bounty_pool < 1000}
              className="cp-btn-primary"
              data-testid="publish-now"
            >
              {busy ? "Proceeding…" : "Pay & Publish"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const Field = ({ label, children }) => (
  <label className="block">
    <span className="text-[12px] font-medium text-[var(--muted)]">{label}</span>
    <div className="mt-1.5">{children}</div>
  </label>
);

const Pill = ({ label, value, highlighted = false }) => (
  <div
    className={`p-3.5 rounded-[12px] border ${
      highlighted
        ? "bg-[var(--accent-soft)] border-[var(--accent-mid)]"
        : "bg-[var(--bg)] border-[var(--border)]"
    }`}
  >
    <p className="text-[11.5px] text-[var(--muted)]">{label}</p>
    <p
      className="text-[18px] font-bold mt-1 leading-tight"
      style={{ color: highlighted ? "var(--accent)" : "var(--text)" }}
    >
      {value}
    </p>
  </div>
);
