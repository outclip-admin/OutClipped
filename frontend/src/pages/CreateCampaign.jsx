import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { createCampaign, updateCampaign, getCampaign, uploadFile, API_BASE } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { Check, Info, FileText, FolderOpen, IndianRupee, ImagePlus, X } from "lucide-react";
// done by freebuff: creator categories come from the shared niche list
import { CAMPAIGN_CATEGORIES } from "@/lib/niches";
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
    title: "", content_type: "", description: "", thumbnail_url: "",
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
            thumbnail_url: res.thumbnail_url || "",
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
            // done by freebuff: budget input is the total the creator pays (editor pool + platform fee)
            bounty_pool: res.bounty_pool != null ? Number(res.bounty_pool) + Number(res.platform_fee_amount || 0) : 10000,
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

  const [thumbUploading, setThumbUploading] = useState(false);
  const [thumbError, setThumbError] = useState("");
  const handleThumbUpload = async (file) => {
    if (!file) return;
    setThumbError("");
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
      setThumbError("Use a PNG, JPG, WEBP or GIF image.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setThumbError("Image must be under 8MB.");
      return;
    }
    setThumbUploading(true);
    try {
      const up = await uploadFile(file);
      setF("thumbnail_url", `${API_BASE}/files/${up.path}`);
    } catch (e) {
      setThumbError(e?.response?.data?.detail || "Upload failed. Please try again.");
    } finally {
      setThumbUploading(false);
    }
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

  // done by freebuff: the creator pays the budget total; 15% is the platform fee and the rest is the editor pool
  const PLATFORM_FEE_RATE = 0.15;
  const budgetTotal = form.bounty_pool || 0;
  const fee = budgetTotal * PLATFORM_FEE_RATE;
  const editorPool = budgetTotal - fee;
  const totalPayable = budgetTotal;

  return (
    <div data-testid="create-campaign">
      <header className="mb-5">
        <h1 className="text-[24px] font-bold leading-[1.33] text-[var(--text)]">
          {editId ? "Edit campaign" : "Create campaign"}
        </h1>
        <p className="text-[14px] text-[var(--muted)] mt-1">
          Configure your campaign details, editor brief, assets, and budget.
        </p>
      </header>

      {/* Stepper */}
      <div className="flex items-center gap-2 mb-5 max-w-3xl overflow-x-auto pb-1">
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
                className={`flex items-center gap-2 px-4 h-10 rounded-[12px] border flex-shrink-0 text-[14px] font-medium transition-colors ${
                  isActive
                    ? "bg-[var(--nav-active)] text-[var(--text)] border-[var(--border-hover)]"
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
      <div className="cp-card p-5 sm:p-6 max-w-3xl">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">Campaign information</h2>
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
                {/* done by freebuff: keep old values (e.g. IRL) visible in edit mode */}
                {form.content_type && !CAMPAIGN_CATEGORIES.includes(form.content_type) && (
                  <option value={form.content_type}>{form.content_type}</option>
                )}
                {CAMPAIGN_CATEGORIES.map((t) => (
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
            <Field label="Campaign thumbnail">
              <div className="flex items-center gap-4 flex-wrap" data-testid="f-thumbnail">
                <div className="w-[120px] h-[120px] rounded-[16px] border border-[var(--border)] bg-[var(--elevated)] overflow-hidden flex items-center justify-center shrink-0 relative">
                  {form.thumbnail_url ? (
                    <>
                      <img src={form.thumbnail_url} alt="Thumbnail preview" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setF("thumbnail_url", "")}
                        className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center"
                        aria-label="Remove thumbnail"
                        data-testid="thumb-remove"
                      >
                        <X size={13} />
                      </button>
                    </>
                  ) : (
                    <ImagePlus size={26} className="text-[var(--muted)]" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="cp-btn-ghost cursor-pointer">
                    {thumbUploading ? "Uploading…" : form.thumbnail_url ? "Replace image" : "Upload image"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      disabled={thumbUploading}
                      onChange={(e) => {
                        handleThumbUpload(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                      data-testid="thumb-input"
                    />
                  </label>
                  <p className="text-[12px] text-[var(--muted)]">
                    Square image recommended (1:1). PNG, JPG, WEBP or GIF up to 8MB.
                  </p>
                  {thumbError && (
                    <p className="text-[12px] text-red-400 font-medium" data-testid="thumb-error">{thumbError}</p>
                  )}
                </div>
              </div>
            </Field>
            <Field label="Allowed submission platforms">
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
                      className={`text-left p-3.5 rounded-[12px] border transition-colors ${
                        selected
                          ? "bg-[var(--nav-active)] border-[var(--border-hover)] text-[var(--text)]"
                          : "bg-transparent border-[var(--border)] text-[var(--muted)] hover:border-[var(--border-hover)] hover:text-[var(--text)]"
                      }`}
                      data-testid={`toggle-platform-${opt.key}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold">{opt.label}</span>
                        <span
                          className={`w-5 h-5 rounded-[6px] border flex items-center justify-center ${
                            selected
                              ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]"
                              : "border-[var(--border)] bg-transparent"
                          }`}
                        >
                          {selected && <Check size={12} strokeWidth={3} />}
                        </span>
                      </div>
                      <p className="text-[12px] text-[var(--muted)] mt-1">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
              <p className="text-[12px] text-[var(--muted)] mt-1.5">
                Select at least one platform. Existing campaigns default to YouTube Shorts only.
              </p>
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
              <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">Campaign brief</h2>
              <p className="text-[14px] text-[var(--muted)] mt-0.5">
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
              <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">Assets</h2>
              <p className="text-[14px] text-[var(--muted)] mt-0.5">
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
            <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">Funding</h2>

            <div className="grid md:grid-cols-2 gap-3.5">
              <Field label="Campaign budget (₹, total you pay)">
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
              <Pill label="Campaign budget (you pay)" value={`₹${fmt(totalPayable)}`} highlighted />
              <Pill label="Platform service fee (15%)" value={`₹${fmt(fee)}`} />
              <Pill label="Editor pool" value={`₹${fmt(editorPool)}`} />
            </div>

            <div className="p-4 rounded-[12px] border border-[var(--border)] bg-[var(--bg)] space-y-1.5">
              <p className="text-[12px] font-semibold text-[var(--text)]">
                Campaign checkout &amp; payment
              </p>
              <p className="text-[13px] text-[var(--muted)]">
                The 15% platform fee is included in your budget. You pay ₹{fmt(totalPayable)} and editors see a pool of ₹{fmt(editorPool)}.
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
    <span className="text-[14px] font-medium text-[var(--muted)]">{label}</span>
    <div className="mt-1.5">{children}</div>
  </label>
);

const Pill = ({ label, value, highlighted = false }) => (
  <div
    className={`p-4 rounded-[12px] border tabular-nums ${
      highlighted
        ? "bg-[var(--accent-soft)] border-[var(--accent-mid)]"
        : "bg-[var(--elevated)] border-[var(--border)]"
    }`}
  >
    <p className="text-[12px] text-[var(--muted)]">{label}</p>
    <p
      className="text-[20px] font-bold mt-1 leading-[1.4] cp-heading"
      style={{ color: highlighted ? "var(--accent)" : "var(--text)" }}
    >
      {value}
    </p>
  </div>
);
