import React, { useState } from "react";
import { Twitter, Instagram, MessageCircle, Mail, Globe, ExternalLink, Send } from "lucide-react";

// Outclip official contact channels
const SOCIALS = [
  { Icon: Twitter,        label: "Twitter / X", handle: "@outclip",       href: "https://twitter.com/outclip" },
  { Icon: Instagram,      label: "Instagram",   handle: "@out.clippedu",  href: "https://www.instagram.com/out.clippedu?igsh=YzI3eTYyY3NxODNn" },
  { Icon: MessageCircle,  label: "Discord",     handle: "Join the server",href: "https://discord.gg/outclip" },
  { Icon: Mail,           label: "Email",       handle: "hello@outclip.io",href:"https://mail.google.com/mail/?view=cm&fs=1&to=hello@outclip.io" },
  { Icon: Globe,          label: "Website",     handle: "outclip.io",     href: "https://outclip.io" },
];

export default function ContactUs() {
  const [form, setForm] = useState({ subject: "", message: "" });
  const [sent, setSent] = useState(false);

  const send = () => {
    if (!form.subject || !form.message) return;
    const body = encodeURIComponent(form.message + "\n\n— sent from Outclip Contact form");
    const subject = encodeURIComponent(form.subject);
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=hello@outclip.io&su=${subject}&body=${body}`;
    window.open(gmailUrl, "_blank");
    setSent(true);
    setTimeout(() => setSent(false), 3000);
  };

  return (
    <div data-testid="contact-page">
      <header className="mb-6 sm:mb-8">
        <p className="font-mono text-xs tracking-[0.3em] text-[color:var(--muted,var(--ed-muted,#5c5c5c))]">CONTACT US</p>
        <h1 className="font-display text-4xl md:text-5xl font-black mt-1">We're listening.</h1>
        <p className="text-[color:var(--muted,var(--ed-muted,#5c5c5c))] mt-3 max-w-2xl">
          Hit us up on any of the channels below or shoot us a message. We typically reply within 24 hours on weekdays.
        </p>
      </header>

      <div className="grid lg:grid-cols-5 gap-6">
        {/* socials list */}
        <section className="lg:col-span-3" data-testid="contact-socials">
          <h2 className="font-display text-2xl font-black mb-4">Official channels</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            {SOCIALS.map(({ Icon, label, handle, href }) => (
              <a key={label} href={href} target="_blank" rel="noreferrer"
                 className="oc-card group flex items-center gap-4 transition-colors hover:border-[color:var(--border-hover,#868686)]"
                 data-testid={`contact-${label.toLowerCase().replace(/[^a-z]/g, "")}`}>
                <div
                  className="w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0"
                  style={{
                    background: "var(--elevated, #000)",
                    color: "var(--accent, #2CFF05)",
                    border: "1px solid var(--border, #000)",
                  }}
                >
                  <Icon size={22} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-display font-black text-lg leading-tight">{label}</p>
                  <p className="font-mono text-xs truncate" style={{ color: "var(--muted, var(--ed-muted, #5c5c5c))" }}>{handle}</p>
                </div>
                <ExternalLink size={16} className="opacity-50 group-hover:opacity-100" />
              </a>
            ))}
          </div>
        </section>

        {/* quick message form */}
        <section className="lg:col-span-2" data-testid="contact-form">
          <h2 className="font-display text-2xl font-black mb-4">Drop a message</h2>
          <div className="oc-card space-y-4">
            <label className="block">
              <span className="font-mono text-[10px] tracking-[0.2em] text-[color:var(--muted,var(--ed-muted,#5c5c5c))]">SUBJECT</span>
              <input value={form.subject} onChange={e => setForm({ ...form, subject: e.target.value })}
                     placeholder="What's this about?"
                     className="oc-input mt-1" data-testid="contact-subject" />
            </label>
            <label className="block">
              <span className="font-mono text-[10px] tracking-[0.2em] text-[color:var(--muted,var(--ed-muted,#5c5c5c))]">MESSAGE</span>
              <textarea rows={6} value={form.message} onChange={e => setForm({ ...form, message: e.target.value })}
                        placeholder="Tell us more…"
                        className="oc-input mt-1" data-testid="contact-message" />
            </label>
            <button onClick={send} disabled={!form.subject || !form.message}
                    className="oc-btn oc-btn-primary w-full" data-testid="contact-send">
              <Send size={16}/> {sent ? "Opened your email…" : "Send via email"}
            </button>
            <p className="font-mono text-[10px] tracking-[0.15em] text-[color:var(--muted,var(--ed-muted,#5c5c5c))] text-center">
              OPENS YOUR DEFAULT EMAIL APP → HELLO@OUTCLIP.IO
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
