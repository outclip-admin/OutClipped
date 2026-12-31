import React, { useState, useEffect } from "react";
import {
  X, Mail, Sparkles, Send, Copy, Check, MessageSquare, ShieldCheck
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import "@/styles/creator-theme.css";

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
      const match = String(editor.socials.base_rate).match(/\d+/);
      setBudget(match ? match[0] : "");
    } else {
      setBudget("");
    }
    setFootageLink("");
    setNotes("");
    setActiveTab("template");
  }, [editor, isOpen]);

  if (!isOpen || !editor) return null;

  const editorDisplay = editor.display_name || editor.name || `@${editor.username}`;
  const emailAddress = editor.email || "hello@outclip.io";
  const isEmailPrivate = !editor.email;
  const discordHandle = editor.socials?.discord;

  const emailBody = `Hi ${editor.display_name || editor.name || editor.username || "Editor"},

I found your portfolio on OutClipped and would love to work with you!

Here are the project details:
• Project Type: ${gigType}
• Budget: ${budget ? "₹" + budget : "Open for discussion"}
• Assets / References Link: ${footageLink || "Will provide shortly"}
• Notes / Deadline: ${notes || "Standard turnaround"}

Let me know your availability so we can get started!

Best,
${currentUser?.display_name || currentUser?.name || "Creator"}`;

  const emailSubject = `OutClipped Collab Offer: ${gigType} (${
    budget ? "₹" + budget : "Negotiable"
  })${isEmailPrivate ? ` (for @${editor.username})` : ""}`;

  const handleSendTemplate = () => {
    const subjectEncoded = encodeURIComponent(emailSubject);
    const bodyEncoded = encodeURIComponent(emailBody);
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
      emailAddress
    )}&su=${subjectEncoded}&body=${bodyEncoded}`;
    window.open(gmailUrl, "_blank");
    onClose();
  };

  const handleLaunchCustom = () => {
    const subjectEncoded = encodeURIComponent(
      `OutClipped Collaboration Inquiry${isEmailPrivate ? ` (for @${editor.username})` : ""}`
    );
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
      emailAddress
    )}&su=${subjectEncoded}`;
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
    "Custom Project",
  ];

  // Fallback dark tokens when HireEmailModal is opened outside .creator-portal (e.g. PublicProfile)
  const surfaceStyle = {
    background: "var(--card, #252525)",
    color: "var(--text, #f5f5f5)",
    border: "1px solid var(--border, #424242)",
    boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55)",
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
  };

  const inputStyle = {
    background: "var(--elevated, #1e1e1e)",
    color: "var(--text, #f5f5f5)",
    border: "1px solid var(--border, #424242)",
  };

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-sm z-[9999] overflow-y-auto flex items-center justify-center p-4"
      onClick={onClose}
      data-testid="hire-modal-overlay"
    >
      <div
        className="w-full max-w-xl rounded-[24px] p-6 relative my-auto max-h-[90vh] overflow-y-auto"
        style={surfaceStyle}
        onClick={(e) => e.stopPropagation()}
        data-testid="hire-modal"
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 w-8 h-8 rounded-full flex items-center justify-center transition-colors hover:opacity-90"
          style={{
            color: "var(--muted, #bebebe)",
            background: "var(--nav-hover, rgba(255,255,255,0.05))",
          }}
          aria-label="Close modal"
          data-testid="hire-modal-close"
        >
          <X size={17} />
        </button>

        {/* Header */}
        <div className="mb-5 pr-8">
          <p
            className="text-[12px] font-semibold tracking-wide uppercase mb-1"
            style={{ color: "var(--accent, #4c6ef5)" }}
          >
            Collaboration
          </p>
          <h2
            className="text-[22px] font-bold leading-[1.33] truncate"
            style={{
              fontFamily: "'Geist', 'Inter', sans-serif",
              color: "var(--text, #f5f5f5)",
            }}
            title={editorDisplay}
          >
            Hire {editorDisplay}
          </h2>
          <p className="text-[13.5px] mt-1" style={{ color: "var(--muted, #bebebe)" }}>
            Send a structured collaboration offer or open a direct email draft.
          </p>
        </div>

        {/* Segmented Control Tabs */}
        <div
          className="flex p-1 rounded-[12px] mb-5 gap-1"
          style={{
            background: "var(--elevated, #141414)",
            border: "1px solid var(--border, #424242)",
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab("template")}
            className="flex-1 h-9 text-[13px] font-medium rounded-[9px] flex items-center justify-center gap-1.5 transition-all"
            style={
              activeTab === "template"
                ? {
                    background: "var(--card, #2e2e2e)",
                    color: "var(--text, #f5f5f5)",
                    border: "1px solid var(--border-hover, #6e6e6e)",
                  }
                : {
                    background: "transparent",
                    color: "var(--muted, #bebebe)",
                    border: "1px solid transparent",
                  }
            }
            data-testid="tab-template"
          >
            <Sparkles size={14} style={{ color: activeTab === "template" ? "var(--accent, #4c6ef5)" : "currentColor" }} />
            <span>Quick Template</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("custom")}
            className="flex-1 h-9 text-[13px] font-medium rounded-[9px] flex items-center justify-center gap-1.5 transition-all"
            style={
              activeTab === "custom"
                ? {
                    background: "var(--card, #2e2e2e)",
                    color: "var(--text, #f5f5f5)",
                    border: "1px solid var(--border-hover, #6e6e6e)",
                  }
                : {
                    background: "transparent",
                    color: "var(--muted, #bebebe)",
                    border: "1px solid transparent",
                  }
            }
            data-testid="tab-custom"
          >
            <Mail size={14} style={{ color: activeTab === "custom" ? "var(--accent, #4c6ef5)" : "currentColor" }} />
            <span>Custom Mail</span>
          </button>
        </div>

        {/* Private Email Routing Callout */}
        {isEmailPrivate && (
          <div
            className="mb-5 p-3.5 rounded-[12px] flex items-start gap-3 text-[13px]"
            style={{
              background: "var(--accent-soft, rgba(76, 110, 245, 0.14))",
              border: "1px solid var(--accent-mid, rgba(124, 156, 255, 0.38))",
            }}
          >
            <ShieldCheck
              size={18}
              className="shrink-0 mt-0.5"
              style={{ color: "var(--accent, #4c6ef5)" }}
            />
            <div className="space-y-1 min-w-0">
              <p className="font-semibold text-[13px]" style={{ color: "var(--text, #f5f5f5)" }}>
                Editor email is private
              </p>
              <p className="text-[12.5px] leading-relaxed" style={{ color: "var(--muted, #bebebe)" }}>
                Your inquiry will be safely routed through{" "}
                <strong style={{ color: "var(--text, #f5f5f5)" }}>OutClipped Support</strong> directly to{" "}
                <span className="font-mono">@{editor.username}</span>.
              </p>
              {discordHandle && (
                <div className="pt-1 flex items-center gap-1.5 flex-wrap text-[12px]">
                  <MessageSquare size={13} style={{ color: "var(--accent, #4c6ef5)" }} />
                  <span style={{ color: "var(--muted, #bebebe)" }}>Discord:</span>
                  <code
                    className="px-2 py-0.5 rounded-[6px] font-mono text-[12px] select-all"
                    style={{
                      background: "var(--elevated, #1e1e1e)",
                      color: "var(--text, #f5f5f5)",
                      border: "1px solid var(--border, #424242)",
                    }}
                  >
                    {discordHandle}
                  </code>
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
              <label
                className="block text-[12px] font-medium mb-2"
                style={{ color: "var(--muted, #bebebe)" }}
              >
                Project / gig type
              </label>
              <div className="flex flex-wrap gap-2">
                {gigTypes.map((type) => {
                  const isActive = gigType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setGigType(type)}
                      className="px-3 py-1.5 rounded-[10px] text-[12.5px] font-medium transition-colors"
                      style={
                        isActive
                          ? {
                              background: "var(--accent, #4c6ef5)",
                              color: "var(--on-accent, #ffffff)",
                              border: "1px solid var(--accent, #4c6ef5)",
                            }
                          : {
                              background: "var(--elevated, #1e1e1e)",
                              color: "var(--muted, #bebebe)",
                              border: "1px solid var(--border, #424242)",
                            }
                      }
                      data-testid={`chip-gig-type-${type.replace(/\s+/g, "-").toLowerCase()}`}
                    >
                      {type}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Budget & Link Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  className="block text-[12px] font-medium mb-1.5"
                  style={{ color: "var(--muted, #bebebe)" }}
                >
                  Offered budget (₹ INR)
                </label>
                <input
                  type="number"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder={
                    editor.socials?.base_rate
                      ? `Base: ${editor.socials.base_rate}`
                      : "e.g. 5000"
                  }
                  className="w-full px-3.5 py-2.5 rounded-[12px] text-[14px] outline-none tabular-nums focus:!border-[var(--accent,#4c6ef5)]"
                  style={inputStyle}
                  data-testid="input-budget"
                />
              </div>

              <div>
                <label
                  className="block text-[12px] font-medium mb-1.5"
                  style={{ color: "var(--muted, #bebebe)" }}
                >
                  References / Drive link
                </label>
                <input
                  type="url"
                  value={footageLink}
                  onChange={(e) => setFootageLink(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="w-full px-3.5 py-2.5 rounded-[12px] text-[14px] outline-none focus:!border-[var(--accent,#4c6ef5)]"
                  style={inputStyle}
                  data-testid="input-footage-link"
                />
              </div>
            </div>

            {/* Extra Note / Timeline */}
            <div>
              <label
                className="block text-[12px] font-medium mb-1.5"
                style={{ color: "var(--muted, #bebebe)" }}
              >
                Extra details / delivery timeline
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Turnaround in 48h, dynamic captions style"
                className="w-full px-3.5 py-2.5 rounded-[12px] text-[14px] outline-none focus:!border-[var(--accent,#4c6ef5)]"
                style={inputStyle}
                data-testid="input-notes"
              />
            </div>

            {/* Live Preview Box */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  className="text-[12px] font-medium"
                  style={{ color: "var(--muted, #bebebe)" }}
                >
                  Email live preview
                </label>
                <button
                  type="button"
                  onClick={handleCopyBody}
                  className="text-[12px] font-medium inline-flex items-center gap-1 hover:underline"
                  style={{ color: "var(--accent, #4c6ef5)" }}
                  data-testid="btn-copy-preview"
                >
                  {copied ? (
                    <>
                      <Check size={12} /> Copied
                    </>
                  ) : (
                    <>
                      <Copy size={12} /> Copy text
                    </>
                  )}
                </button>
              </div>

              <div
                className="p-3.5 rounded-[12px] text-[12.5px] whitespace-pre-wrap max-h-44 overflow-y-auto leading-relaxed break-words [overflow-wrap:anywhere]"
                style={inputStyle}
              >
                <div
                  className="pb-2 mb-2 text-[12px] space-y-0.5"
                  style={{
                    borderBottom: "1px solid var(--border, #424242)",
                    color: "var(--muted, #bebebe)",
                  }}
                >
                  <div>
                    <strong style={{ color: "var(--text, #f5f5f5)" }}>To:</strong>{" "}
                    <span className="font-mono select-all">{emailAddress}</span>
                  </div>
                  <div>
                    <strong style={{ color: "var(--text, #f5f5f5)" }}>Subject:</strong>{" "}
                    {emailSubject}
                  </div>
                </div>
                {emailBody}
              </div>
            </div>

            {/* Action Button */}
            <button
              type="button"
              onClick={handleSendTemplate}
              className="w-full h-11 rounded-[12px] font-medium text-[15px] flex items-center justify-center gap-2 transition-opacity hover:opacity-92 cursor-pointer mt-2"
              style={{
                background: "var(--accent, #4c6ef5)",
                color: "var(--on-accent, #ffffff)",
                fontFamily: "'Geist', 'Inter', sans-serif",
              }}
              data-testid="btn-send-template"
            >
              <Send size={15} />
              <span>Open &amp; Send Pre-filled Mail</span>
            </button>
          </div>
        ) : (
          <div className="space-y-5 py-3">
            <div className="text-center space-y-2.5 px-2">
              <div
                className="w-11 h-11 rounded-[12px] mx-auto flex items-center justify-center"
                style={{
                  background: "var(--accent-soft, rgba(76, 110, 245, 0.16))",
                  color: "var(--accent, #4c6ef5)",
                }}
              >
                <Mail size={20} />
              </div>
              <h3
                className="text-[18px] font-bold leading-[1.35]"
                style={{
                  fontFamily: "'Geist', 'Inter', sans-serif",
                  color: "var(--text, #f5f5f5)",
                }}
              >
                Write a custom email to {editorDisplay}
              </h3>
              <p
                className="text-[13.5px] max-w-md mx-auto leading-relaxed"
                style={{ color: "var(--muted, #bebebe)" }}
              >
                Opening your email client will draft an inquiry addressed to{" "}
                <span
                  className="font-mono font-medium"
                  style={{ color: "var(--text, #f5f5f5)" }}
                >
                  {emailAddress}
                </span>
                . Write your customized creative brief directly.
              </p>
            </div>

            <button
              type="button"
              onClick={handleLaunchCustom}
              className="w-full h-11 rounded-[12px] font-medium text-[15px] flex items-center justify-center gap-2 transition-opacity hover:opacity-92 cursor-pointer"
              style={{
                background: "var(--accent, #4c6ef5)",
                color: "var(--on-accent, #ffffff)",
                fontFamily: "'Geist', 'Inter', sans-serif",
              }}
              data-testid="btn-launch-custom"
            >
              <Mail size={15} />
              <span>Launch Mail App</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
