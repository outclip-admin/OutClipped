import React, { useState, useEffect } from "react";
import { X, Mail, Sparkles, Send, Copy, Check, MessageSquare, AlertCircle } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export default function HireEmailModal({ isOpen, onClose, editor }) {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState("template"); // "template" | "custom"
  const [gigType, setGigType] = useState("Single Short / Reel");
  const [budget, setBudget] = useState("");
  const [footageLink, setFootageLink] = useState("");
  const [notes, setNotes] = useState("");
  const [copied, setCopied] = useState(false);

  // Prefill budget if editor has a base rate specified
  useEffect(() => {
    if (editor?.socials?.base_rate) {
      // Extract first sequence of digits from base_rate string (e.g., "5000/short" -> "5000")
      const match = String(editor.socials.base_rate).match(/\d+/);
      if (match) {
        setBudget(match[0]);
      } else {
        setBudget("");
      }
    } else {
      setBudget("");
    }
    // Reset state
    setFootageLink("");
    setNotes("");
    setActiveTab("template");
  }, [editor, isOpen]);

  if (!isOpen || !editor) return null;

  const emailAddress = editor.email || "hello@outclip.io";
  const isEmailPrivate = !editor.email;
  const discordHandle = editor.socials?.discord;

  // Template Body Construction
  const emailBody = `Hi ${editor.name || editor.username || "Editor"},

I found your portfolio on Outclip and would love to work with you!

Here are the project details:
• Project Type: ${gigType}
• Budget: ${budget ? "₹" + budget : "Open for discussion"}
• Assets / References Link: ${footageLink || "Will provide shortly"}
• Notes / Deadline: ${notes || "Standard turnaround"}

Let me know your availability so we can get started!

Best,
${currentUser?.name || "Creator"}`;

  const emailSubject = `Outclip Collab Offer: ${gigType} (${budget ? "₹" + budget : "Negotiable"})${isEmailPrivate ? ` (for @${editor.username})` : ""}`;

  const handleSendTemplate = () => {
    const subjectEncoded = encodeURIComponent(emailSubject);
    const bodyEncoded = encodeURIComponent(emailBody);
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(emailAddress)}&su=${subjectEncoded}&body=${bodyEncoded}`;
    window.open(gmailUrl, "_blank");
    onClose();
  };

  const handleLaunchCustom = () => {
    const subjectEncoded = encodeURIComponent(`Outclip Collaboration Inquiry${isEmailPrivate ? ` (for @${editor.username})` : ""}`);
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(emailAddress)}&su=${subjectEncoded}`;
    window.open(gmailUrl, "_blank");
    onClose();
  };

  const handleCopyBody = () => {
    navigator.clipboard.writeText(emailBody);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const gigTypes = [
    "Single Short / Reel",
    "Monthly Retainer (10-20 Clips)",
    "Long-form Editing",
    "Custom Project"
  ];

  return (
    <div 
      className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] overflow-y-auto flex items-start justify-center p-4 md:py-8" 
      onClick={onClose}
      data-testid="hire-modal-overlay"
    >
      <div 
        className="oc-card bg-white border-4 border-black rounded-3xl p-6 md:p-8 max-w-xl w-full shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] relative animate-in zoom-in-95 duration-200 text-black my-auto max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
        data-testid="hire-modal"
      >
        {/* Close Button */}
        <button 
          onClick={onClose} 
          className="absolute right-4 top-4 text-[#2D2D2D] hover:text-black transition-colors"
          aria-label="Close modal"
          data-testid="hire-modal-close"
        >
          <X size={20} className="border-2 border-black rounded-full p-0.5 hover:bg-gray-100" />
        </button>

        {/* Header */}
        <div className="mb-6">
          <p className="font-mono text-xs tracking-[0.3em] text-[#BF00FF] font-bold uppercase mb-1">COLLABORATION</p>
          <h2 className="font-display text-2xl font-black text-black uppercase leading-tight truncate" title={editor.name || `@${editor.username}`}>
            Hire {editor.name || `@${editor.username}`}
          </h2>
          <p className="text-xs text-zinc-500 font-mono mt-1">
            Send a collaborative offer or open direct email channels.
          </p>
        </div>

        {/* Segmented Control Tabs */}
        <div className="flex bg-gray-100 p-1 rounded-2xl border-2 border-black mb-6">
          <button
            onClick={() => setActiveTab("template")}
            className={`flex-1 py-2.5 text-xs font-mono font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "template"
                ? "bg-black text-white shadow-sm"
                : "text-zinc-600 hover:text-black bg-transparent"
            }`}
            data-testid="tab-template"
          >
            <Sparkles size={13} /> Quick Template
          </button>
          <button
            onClick={() => setActiveTab("custom")}
            className={`flex-1 py-2.5 text-xs font-mono font-bold rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              activeTab === "custom"
                ? "bg-black text-white shadow-sm"
                : "text-zinc-600 hover:text-black bg-transparent"
            }`}
            data-testid="tab-custom"
          >
            <Mail size={13} /> Custom Mail
          </button>
        </div>

        {/* Fallback Warning Box for Private Emails */}
        {isEmailPrivate && (
          <div className="mb-5 p-3.5 bg-[#BF00FF]/10 border-2 border-[#BF00FF] rounded-2xl flex gap-3 text-xs text-black">
            <AlertCircle size={18} className="text-[#BF00FF] shrink-0 mt-0.5" />
            <div className="space-y-1 font-mono">
              <p className="font-bold text-[#BF00FF]">📧 EDITOR EMAIL IS PRIVATE</p>
              <p className="text-[11px] text-zinc-700">
                Your email inquiry will be safely routed via **Outclip Support** proxy to the editor.
              </p>
              {discordHandle && (
                <div className="mt-2 flex items-center gap-1.5">
                  <MessageSquare size={12} className="text-[#BF00FF]" />
                  <span>Alternatively, copy and message on Discord: <strong className="text-black bg-[#BF00FF]/25 px-1.5 py-0.5 rounded border border-black/10 select-all">{discordHandle}</strong></span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab Contents */}
        {activeTab === "template" ? (
          <div className="space-y-4">
            {/* Project / Gig Type Selectable Chips */}
            <div>
              <label className="block text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider mb-2">Project / Gig Type</label>
              <div className="flex flex-wrap gap-2">
                {gigTypes.map((type) => {
                  const isActive = gigType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setGigType(type)}
                      className={`px-3 py-1.5 rounded-xl border-2 border-black font-mono text-[11px] font-bold transition-all ${
                        isActive
                          ? "bg-[#BF00FF] text-white shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] translate-y-[-1px]"
                          : "bg-white text-black hover:bg-gray-100"
                      }`}
                      data-testid={`chip-gig-type-${type.replace(/\s+/g, "-").toLowerCase()}`}
                    >
                      {type}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Budget & Link Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider mb-1">Offered Budget (₹ INR)</label>
                <input 
                  type="number" 
                  value={budget} 
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder={editor.socials?.base_rate ? `Prefill: ${editor.socials.base_rate}` : "Enter budget amount"}
                  className="w-full p-2.5 bg-white border-2 border-black rounded-xl text-xs text-black font-mono outline-none focus:ring-2 focus:ring-[#2CFF05]"
                  data-testid="input-budget"
                />
              </div>

              <div>
                <label className="block text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider mb-1">References / Drive Link</label>
                <input 
                  type="url" 
                  value={footageLink} 
                  onChange={(e) => setFootageLink(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="w-full p-2.5 bg-white border-2 border-black rounded-xl text-xs text-black font-mono outline-none focus:ring-2 focus:ring-[#2CFF05]"
                  data-testid="input-footage-link"
                />
              </div>
            </div>

            {/* Extra Note / Timeline */}
            <div>
              <label className="block text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider mb-1">Extra Details / Delivery Timeline</label>
              <input 
                type="text" 
                value={notes} 
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Turnaround in 48h / need custom captions style"
                className="w-full p-2.5 bg-white border-2 border-black rounded-xl text-xs text-black font-mono outline-none focus:ring-2 focus:ring-[#2CFF05]"
                data-testid="input-notes"
              />
            </div>

            {/* Live Preview Box */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-wider">Email Live Preview</label>
                <button
                  type="button"
                  onClick={handleCopyBody}
                  className="text-[10px] font-mono text-[#BF00FF] font-bold flex items-center gap-1 hover:underline"
                  data-testid="btn-copy-preview"
                >
                  {copied ? (
                    <>
                      <Check size={10} /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy size={10} /> Copy Text
                    </>
                  )}
                </button>
              </div>
              <div className="p-3 bg-zinc-50 border-2 border-black rounded-2xl text-[11px] font-mono text-zinc-800 whitespace-pre-wrap max-h-40 overflow-y-auto leading-relaxed break-words break-all [overflow-wrap:anywhere]">
                <div className="border-b border-black/10 pb-1.5 mb-1.5 text-zinc-500 text-[10px]">
                  <strong>To:</strong> <span className="font-mono break-all text-xs select-all">{emailAddress}</span> <br />
                  <strong>Subject:</strong> {emailSubject}
                </div>
                {emailBody}
              </div>
            </div>

            {/* Action Button */}
            <button
              onClick={handleSendTemplate}
              className="w-full py-3 bg-[#2CFF05] text-black font-display font-black text-xs rounded-xl border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:translate-y-[-2px] hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] transition-all flex items-center justify-center gap-2 mt-4"
              data-testid="btn-send-template"
            >
              <Send size={14} /> Open & Send Pre-filled Mail
            </button>
          </div>
        ) : (
          <div className="space-y-6 py-4">
            <div className="text-center space-y-2">
              <Mail size={32} className="mx-auto text-black border-2 border-black rounded-lg p-1" />
              <h3 className="font-display font-black text-lg text-black">Write a custom email to {editor.name || `@${editor.username}`}</h3>
              <p className="text-xs text-zinc-500 font-mono max-w-sm mx-auto">
                Opening your email application will draft a clean inquiry subject addressed to {emailAddress}. Write your own customized creative brief directly.
              </p>
            </div>

            {/* Action Button */}
            <button
              onClick={handleLaunchCustom}
              className="w-full py-3 bg-[#2CFF05] text-black font-display font-black text-xs rounded-xl border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] hover:translate-y-[-2px] hover:shadow-[6px_6px_0px_0px_rgba(0,0,0,1)] transition-all flex items-center justify-center gap-2"
              data-testid="btn-launch-custom"
            >
              <Mail size={14} /> Launch Mail App
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
