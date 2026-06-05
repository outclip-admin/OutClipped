import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getCampaign, joinCampaign, publishCampaign, cancelCampaign, approvePayout,
         submitClip, listClips, lbCampaign, ytFetch, uploadFile } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { ArrowLeft, Upload, Play, Trophy } from "lucide-react";

const fmt = (n) => Intl.NumberFormat("en-US").format(Math.round(n || 0));

export default function CampaignDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [c, setC] = useState(null);
  const [clips, setClips] = useState([]);
  const [lb, setLb] = useState([]);
  const [tab, setTab] = useState("OVERVIEW");
  const [showSubmit, setShowSubmit] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const [cc, cl, l] = await Promise.all([getCampaign(id), listClips({ campaign_id: id }), lbCampaign(id)]);
    setC(cc); setClips(cl); setLb(l);
  };
  useEffect(() => { refresh(); }, [id]);

  if (!c) return <p className="font-mono text-sm oc-pulse">LOADING…</p>;

  const myPart = lb.find(r => r.editor?.user_id === user?.user_id);
  const isCreator = user?.user_id === c.creator_id;
  const isEditor = user?.role === "EDITOR";
  const joined = !!myPart;
  const acceptingClips = ["OPEN", "CLOSING_SOON"].includes(c.status);

  const handleJoin = async (channel) => {
    setBusy(true);
    try {
      await joinCampaign(id, channel);
      setShowJoin(false);
      await refresh();
    } catch (e) { alert(e.response?.data?.detail || "Failed"); }
    finally { setBusy(false); }
  };
  const handlePublish = async () => { setBusy(true); try { await publishCampaign(id); await refresh(); } finally { setBusy(false); } };
  const handleCancel = async () => { setBusy(true); try { await cancelCampaign(id); await refresh(); } finally { setBusy(false); } };
  const handlePayout = async () => { setBusy(true); try { await approvePayout(id); await refresh(); } finally { setBusy(false); } };

  return (
    <div data-testid="campaign-detail">
      <button onClick={() => navigate(-1)} className="font-mono text-xs tracking-[0.2em] flex items-center gap-1 mb-6" data-testid="back-btn">
        <ArrowLeft size={14}/> BACK
      </button>

      <div className="grid lg:grid-cols-3 gap-6 mb-8">
        <div className="lg:col-span-2 oc-card">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            <span className="oc-chip" style={{ background: c.status === "OPEN" ? "#2CFF05" : c.status === "CLOSING_SOON" ? "#BF00FF" : "#2D2D2D",
              color: c.status === "OPEN" ? "#000" : "#fff" }}>{c.status.replace("_", " ")}</span>
            <span className="oc-chip" style={{ background: "#fff", color: "#000", border: "1.5px solid #000" }}>{c.content_type}</span>
            {c.escrow_funded && <span className="oc-chip" style={{ background: "#000", color: "#2CFF05" }}>ESCROW FUNDED</span>}
          </div>
          <h1 className="font-display text-4xl md:text-5xl font-black">{c.title}</h1>
          {c.creator && <p className="text-[#2D2D2D] mt-3">by {c.creator.name}</p>}
          <div className="mt-6 grid grid-cols-3 gap-4">
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">BOUNTY POOL</p><p className="font-display font-black text-2xl">₹{fmt(c.bounty_pool)}</p></div>
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">EDITORS</p><p className="font-display font-black text-2xl">{c.participant_count}</p></div>
            <div><p className="font-mono text-[10px] text-[#2D2D2D]">CLIPS</p><p className="font-display font-black text-2xl">{c.clip_count}</p></div>
          </div>
          <div className="mt-6 border-t-2 border-black pt-5">
            <h3 className="font-display text-xl font-black mb-2">Brief</h3>
            <p className="text-sm whitespace-pre-wrap">{c.description}</p>
            <h3 className="font-display text-xl font-black mt-5 mb-2">Clip guidelines</h3>
            <p className="text-sm whitespace-pre-wrap">{c.clip_guidelines}</p>
            {c.source_video_urls?.length > 0 && (
              <>
                <h3 className="font-display text-xl font-black mt-5 mb-2">Source videos</h3>
                <ul className="space-y-2">
                  {c.source_video_urls.map((u, i) => (
                    <li key={i}><a href={u} target="_blank" rel="noreferrer"
                      className="oc-link font-mono text-sm break-all" data-testid={`source-${i}`}>{u}</a></li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>

        <div className="space-y-4">
          {isEditor && acceptingClips && !joined && (
            <button onClick={() => setShowJoin(true)} disabled={busy} className="oc-btn oc-btn-primary w-full" data-testid="join-btn">
              {busy ? "Joining…" : "Join campaign"}
            </button>
          )}
          {isEditor && joined && acceptingClips && (
            <button onClick={() => setShowSubmit(true)} className="oc-btn oc-btn-secondary w-full" data-testid="submit-clip-btn">
              <Upload size={16}/> Submit a clip
            </button>
          )}
          {joined && myPart && (
            <div className="oc-card" style={{ background: "#2CFF05", color: "#000" }} data-testid="my-status">
              <p className="font-mono text-[10px] tracking-[0.25em]">YOUR STATUS</p>
              <p className="font-display text-4xl font-black mt-2">#{myPart.rank}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><p className="font-mono text-[9px]">POINTS</p><p className="font-display font-black">{fmt(myPart.total_points)}</p></div>
                <div><p className="font-mono text-[9px]">PROJECTED</p><p className="font-display font-black">₹{fmt(myPart.projected_payout)}</p></div>
              </div>
            </div>
          )}
          {isCreator && c.status === "DRAFT" && (
            <button onClick={handlePublish} disabled={busy} className="oc-btn oc-btn-primary w-full" data-testid="publish-btn">
              {busy ? "Publishing…" : "Publish (mock escrow)"}
            </button>
          )}
          {isCreator && ["OPEN", "CLOSING_SOON", "UNDER_REVIEW"].includes(c.status) && (
            <button onClick={handlePayout} disabled={busy} className="oc-btn oc-btn-secondary w-full" data-testid="approve-payout-btn">
              {busy ? "Processing…" : "Close & distribute payouts"}
            </button>
          )}
          {isCreator && c.status === "DRAFT" && (
            <button onClick={handleCancel} disabled={busy} className="oc-btn oc-btn-ghost w-full" data-testid="cancel-btn">
              Cancel campaign
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2 mb-6">
        {["OVERVIEW", "CLIPS", "LEADERBOARD"].map(t => (
          <button key={t} onClick={() => setTab(t)} className={`oc-tab ${tab === t ? "active" : ""}`} data-testid={`tab-${t}`}>{t}</button>
        ))}
      </div>

      {tab === "CLIPS" && <ClipsList clips={clips} />}
      {tab === "LEADERBOARD" && <CampaignBoard rows={lb} meId={user?.user_id} />}
      {tab === "OVERVIEW" && (
        <div className="oc-card">
          <h3 className="font-display text-xl font-black mb-3">Points formula</h3>
          <p className="font-mono text-sm">Points = Views × RetentionMult × EngagementMult × HitMult</p>
          <p className="text-sm text-[#2D2D2D] mt-2">Reward share = your points ÷ total campaign points. Pool net of {c.platform_fee_percent}% platform fee.</p>
        </div>
      )}

      {showSubmit && <SubmitClipModal campaign={c} onClose={() => setShowSubmit(false)} onDone={async () => { setShowSubmit(false); await refresh(); }} />}
      {showJoin && <JoinModal busy={busy} onClose={() => setShowJoin(false)} onJoin={handleJoin} />}
    </div>
  );
}

const JoinModal = ({ busy, onClose, onJoin }) => {
  const [channel, setChannel] = useState("");
  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="join-modal">
      <div className="oc-card w-full max-w-lg bg-white">
        <h2 className="font-display text-2xl font-black">Connect your YouTube channel</h2>
        <p className="text-sm text-[#2D2D2D] mt-2">
          To verify that every clip you submit is uploaded from your own channel, paste the YouTube channel
          you'll use for this campaign. You can use a different channel for different campaigns.
        </p>
        <label className="block mt-5">
          <span className="font-mono text-[10px] tracking-[0.2em]">YOUTUBE CHANNEL URL OR @HANDLE</span>
          <input value={channel} onChange={e => setChannel(e.target.value)}
                 placeholder="@scortamo  or  https://youtube.com/@scortamo"
                 className="w-full mt-1 p-3 border-2 border-black rounded-lg font-mono text-sm"
                 data-testid="join-channel-input" autoFocus />
        </label>
        <p className="font-mono text-[10px] tracking-[0.15em] text-[#2D2D2D] mt-2">
          ACCEPTED: https://youtube.com/@handle · https://youtube.com/channel/UC… · @handle
        </p>
        <div className="mt-6 flex gap-3 justify-end">
          <button onClick={onClose} className="oc-btn oc-btn-ghost" data-testid="join-cancel">Cancel</button>
          <button onClick={() => onJoin(channel)} disabled={busy || !channel.trim()}
                  className="oc-btn oc-btn-primary" data-testid="join-confirm">
            {busy ? "Connecting…" : "Connect & join"}
          </button>
        </div>
      </div>
    </div>
  );
};

const ClipsList = ({ clips }) => (
  <div className="oc-card" data-testid="clips-list">
    {clips.length === 0 ? <p className="font-mono text-xs tracking-[0.2em] py-8 text-center">NO CLIPS YET</p> :
      <ul className="space-y-3">
        {clips.map(cl => (
          <li key={cl.clip_id} className="flex items-center gap-3 border-2 border-black rounded-lg p-3" data-testid={`clip-${cl.clip_id}`}>
            <img src={cl.editor?.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${cl.editor?.name}`} className="w-10 h-10 rounded-full border-2 border-black" alt="" />
            <div className="flex-1 min-w-0">
              <p className="font-bold truncate">{cl.editor?.name}</p>
              <a href={cl.clip_url} target="_blank" rel="noreferrer" className="font-mono text-[11px] text-[#BF00FF] truncate block">{cl.clip_url}</a>
            </div>
            <div className="text-right">
              <p className="font-display font-black text-lg">{fmt(cl.points)}</p>
              <p className="font-mono text-[10px] text-[#2D2D2D]">{fmt(cl.views)} VIEWS</p>
            </div>
            {cl.analytics_verified && <span className="oc-chip" style={{ background: "#2CFF05", color: "#000" }}>VERIFIED</span>}
          </li>
        ))}
      </ul>}
  </div>
);

const CampaignBoard = ({ rows, meId }) => (
  <div className="oc-card" data-testid="campaign-leaderboard">
    {rows.length === 0 ? <p className="font-mono text-xs tracking-[0.2em] py-8 text-center">EMPTY — BE FIRST TO SUBMIT</p> :
      <ol className="space-y-2">
        {rows.map(r => {
          const isMe = r.editor?.user_id === meId;
          const bg = r.rank === 1 ? "#2CFF05" : r.rank === 2 ? "#BF00FF" : r.rank === 3 ? "#2D2D2D" : (isMe ? "#000" : "#fff");
          const fg = r.rank <= 3 ? (r.rank === 1 ? "#000" : "#fff") : (isMe ? "#2CFF05" : "#000");
          return (
            <li key={r.editor?.user_id} className="flex items-center gap-4 p-3 rounded-lg border-2 border-black"
              style={{ background: bg, color: fg }} data-testid={`lb-row-${r.rank}`}>
              <span className="font-display font-black text-2xl w-10">#{r.rank}</span>
              <img src={r.editor?.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${r.editor?.name}`} className="w-9 h-9 rounded-full border-2 border-black" alt="" />
              <div className="flex-1 min-w-0">
                <p className="font-bold truncate">{r.editor?.name} {isMe && <span className="font-mono text-[10px]">(YOU)</span>}</p>
                <p className="font-mono text-[10px] opacity-80">{r.clips_submitted} clips</p>
              </div>
              <div className="text-right">
                <p className="font-display font-black">{fmt(r.total_points)} pts</p>
                <p className="font-mono text-[10px] opacity-80">₹{fmt(r.projected_payout)} · {r.reward_share_pct}%</p>
              </div>
            </li>
          );
        })}
      </ol>}
  </div>
);

const SubmitClipModal = ({ campaign, onClose, onDone }) => {
  const [form, setForm] = useState({ platform: "YOUTUBE_SHORTS", clip_url: "", views: 0, retention_pct: 0, engagement_pct: 0 });
  const [screenshot, setScreenshot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [autoMsg, setAutoMsg] = useState("");

  const tryAuto = async () => {
    if (!form.clip_url) return;
    setAutoMsg("Fetching from YouTube…");
    try {
      const r = await ytFetch(form.clip_url);
      if (r.ok) {
        setForm(f => ({ ...f, views: r.views, engagement_pct: r.engagement_pct }));
        setAutoMsg(`Auto-filled views & engagement for "${r.title.slice(0, 40)}…"`);
      } else { setAutoMsg(r.message || "Auto-fetch unavailable, enter manually."); }
    } catch { setAutoMsg("Auto-fetch failed, enter manually."); }
  };

  const submit = async () => {
    setBusy(true);
    try {
      let path = null;
      if (screenshot) {
        const up = await uploadFile(screenshot);
        path = up.path;
      }
      await submitClip({
        campaign_id: campaign.campaign_id, ...form,
        views: Number(form.views), retention_pct: Number(form.retention_pct), engagement_pct: Number(form.engagement_pct),
        analytics_screen_path: path,
      });
      onDone();
    } catch (e) { alert(e.response?.data?.detail || "Failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4" data-testid="submit-modal">
      <div className="oc-card w-full max-w-2xl bg-white max-h-[90vh] overflow-y-auto">
        <h2 className="font-display text-2xl font-black mb-4">Submit a clip</h2>
        <div className="space-y-3 text-sm">
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">PLATFORM</span>
            <select value={form.platform} onChange={e => setForm({ ...form, platform: e.target.value })}
              className="w-full mt-1 p-3 border-2 border-black rounded-lg font-medium" data-testid="clip-platform">
              <option value="YOUTUBE_SHORTS">YouTube Shorts</option>
              <option value="TIKTOK">TikTok</option>
              <option value="INSTAGRAM_REELS">Instagram Reels</option>
            </select>
          </label>
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">CLIP URL</span>
            <input value={form.clip_url} onChange={e => setForm({ ...form, clip_url: e.target.value })}
              onBlur={() => form.platform === "YOUTUBE_SHORTS" && tryAuto()}
              placeholder="https://youtube.com/shorts/..." className="w-full mt-1 p-3 border-2 border-black rounded-lg" data-testid="clip-url" />
          </label>
          {autoMsg && <p className="font-mono text-[10px] tracking-[0.15em] text-[#BF00FF]">{autoMsg}</p>}
          <div className="grid grid-cols-3 gap-3">
            {[["views", "VIEWS"], ["retention_pct", "RETENTION %"], ["engagement_pct", "ENGAGEMENT %"]].map(([k, l]) => (
              <label key={k} className="block">
                <span className="font-mono text-[10px] tracking-[0.2em]">{l}</span>
                <input type="number" value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })}
                  className="w-full mt-1 p-3 border-2 border-black rounded-lg" data-testid={`clip-${k}`} />
              </label>
            ))}
          </div>
          <label className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">ANALYTICS SCREENSHOT (proof)</span>
            <input type="file" accept="image/*" onChange={e => setScreenshot(e.target.files[0])}
              className="w-full mt-1 p-3 border-2 border-dashed border-[#2D2D2D] rounded-lg" data-testid="clip-screenshot" />
          </label>
        </div>
        <div className="mt-5 flex gap-3 justify-end">
          <button onClick={onClose} className="oc-btn oc-btn-ghost" data-testid="cancel-submit">Cancel</button>
          <button onClick={submit} disabled={busy || !form.clip_url} className="oc-btn oc-btn-primary" data-testid="confirm-submit">
            {busy ? "Submitting…" : "Submit clip"}
          </button>
        </div>
      </div>
    </div>
  );
};
