import React, { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { updateProfile } from "@/lib/api";

export default function Settings() {
  const { user, setUser } = useAuth();
  const [form, setForm] = useState({
    username: user?.username || "",
    bio: user?.bio || "",
    payout_upi: user?.payout_upi || "",
    is_earnings_public: !!user?.is_earnings_public,
  });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const u = await updateProfile(form);
      setUser(u);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      alert(e.response?.data?.detail || "Failed to update profile");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="settings-page" className="p-6 max-w-4xl mx-auto">
      <header className="mb-8">
        <p className="font-mono text-xs tracking-[0.3em] text-[#2D2D2D]">SETTINGS</p>
        <h1 className="font-display text-4xl md:text-5xl font-black mt-1">Account.</h1>
      </header>

      <div className="oc-card space-y-4">
        <h3 className="font-display text-2xl font-black">Profile</h3>
        {["username", "bio", "payout_upi"].map((k) => (
          <label key={k} className="block">
            <span className="font-mono text-[10px] tracking-[0.2em]">
              {k.toUpperCase().replace("_", " ")}
            </span>
            {k === "bio" ? (
              <textarea
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                rows={3}
                className="w-full mt-1 p-3 border-2 border-black rounded-lg font-bold"
                data-testid={`set-${k}`}
              />
            ) : (
              <input
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                className="w-full mt-1 p-3 border-2 border-black rounded-lg font-bold"
                data-testid={`set-${k}`}
              />
            )}
          </label>
        ))}
        <label className="flex items-center gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={form.is_earnings_public}
            onChange={(e) => setForm({ ...form, is_earnings_public: e.target.checked })}
            className="w-5 h-5"
            data-testid="set-public"
          />
          <span className="text-sm font-bold">Show my earnings publicly on profile</span>
        </label>
        <button
          onClick={save}
          disabled={busy}
          className="oc-btn oc-btn-primary w-full md:w-auto"
          data-testid="save-settings"
        >
          {busy ? "Saving…" : saved ? "Saved ✓" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
