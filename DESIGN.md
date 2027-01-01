# OutClipped — Design System (`DESIGN.md`)

A complete reference of OutClipped's visual language, typography, color palettes, spacing, radii, elevation, and component primitives across all three product surfaces:
1. **Pre-Login Landing & Creator Application** (Warm Cream & Electric Lime on Obsidian)
2. **Creator Portal** (Client Workspace — Neutral Dark/Light + Cobalt)
3. **Editor / Clipper Portal** (Clipper Workspace — Neutral Dark/Light + Cobalt)

---

## 1. Typography

| Surface | Display / Headings | Body / UI | Monospace |
|---|---|---|---|
| **Landing & Footer** | `Instrument Serif` (400, serif) & `Anton` (filmstrip art) | `Inter` (400, 600, 700, 800) | `ui-monospace`, `SFMono-Regular`, `Menlo` |
| **Creator Portal** | `Geist` (700) | `Inter` (400, 500, 600, 700) | `ui-monospace`, `JetBrains Mono` |
| **Editor Portal** | `Geist` (500, 600, 700, 800) | `Geist` (400, 500, 600, 700) | `JetBrains Mono`, `ui-monospace` |

### Type Scale & Rules
- **Page Titles (`h1`):** `24px` (`Geist`, weight `700`, line-height `1.33`, letter-spacing `-0.02em`)
- **Section Headings (`h2`):** `20px` (`Geist`, weight `700`, line-height `1.4`)
- **Landing Hero Title:** `clamp(40px, min(7vw, 9vh), 120px)` (`Instrument Serif`, weight `400`, line-height `1.05`)
- **Primary Button Text:** `16px` (`Geist`, weight `500`, line-height `1.5`)
- **Body / Nav / Inputs:** `14px` (`Inter` / `Geist`, weight `400–500`)
- **Metadata / Captions / Badges:** `12px`
- **Tabular Figures:** `font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1;` on all prices (`₹`), OCV counts, metrics, and tables.

---

## 2. Color Schemes

### A. Pre-Login Landing & Creator Apply (`landing.css`, `CreatorApply.jsx`)
- **Page Background:** `#0b0b0c` with radial glow `radial-gradient(ellipse 60% 45% at 50% 62%, #282a1f, #0b0b0c 100%)`
- **Card / Input Surface:** `#141415`
- **Primary Text:** `#f4efe4` (Warm Cream)
- **Secondary Text:** `#c9c5bb` / `#aaa69c`
- **Primary Accent (CTAs / Focus / Confetti):** `#c6f432` (Electric Lime) with `#0b0b0c` text
- **Borders:** `rgba(244, 239, 228, 0.14)`
- **Filmstrip Artwork:** `#c9431f` frame body, `#ffd23f` sun, `#08080a` sprocket rails

### B. Creator Portal (`creator-theme.css`)
- **Dark Mode (Default — `.creator-portal.dark`):**
  - Background / Sidebar: `#141414`
  - Card Surface: `#252525` (`#2a2a2a` hover)
  - Elevated / Inputs: `#1e1e1e`
  - Borders: `#424242` (`#6e6e6e` strong, `#868686` hover)
  - Text: `#f5f5f5` (primary), `#bebebe` (muted)
  - Primary Accent (Cobalt): `#4c6ef5` (`#3b5bdb` hover, `#2f4fd0` pressed)
  - Secondary Accents: `#4cc2ff` (cyan avatar), `#b69cff` (indigo), `#ff949d` (coral), `#25d366` (WhatsApp / approved status)
- **Light Mode (`.creator-portal`):**
  - Background / Sidebar: `#ffffff`
  - Card Surface: `#f7f7f7` (`#efefef` hover)
  - Text: `#1e1e1e` (never pure black), `#5c5c5c` (muted)
  - Borders: `#dcdcdc`
  - Primary Accent: `#4c6ef5` (`#ffffff` text)

### C. Editor / Clipper Portal (`editor-theme.css`)
- **Dark Mode (Default — `.editor-portal.dark`):**
  - Background / Sidebar: `#141414`
  - Card / Input / Promo Surface: `#252525` (`#2a2a2a` hover)
  - Elevated / Active Toggle Pill: `#2e2e2e`
  - Recessed Toggle Well: `#0d0d0d`
  - Cover Placeholder: `#3a3a3a`
  - Borders / Progress Track: `#424242` (`#868686` hover)
  - Text: `#f5f5f5` (`#ffffff` on media), `#bebebe` (muted), `#a8a8a8` (placeholder)
  - Primary Accent (Cobalt): `#4c6ef5` (`#3b5bdb` hover, `#2f4fd0` deep, `#7c9cff` light)
  - Promo Banner Gradient: `radial-gradient(circle at 20% 18%, #7c9cff 0%, #4c6ef5 46%, #2f4fd0 100%)`
  - Status Green: `#3ddc97` (`#3ddc9726` soft)
  - Error / Danger: `#ff6b6b`
- **Light Mode (`.editor-portal`):**
  - Background: `#f7f7f7`, Surface: `#ffffff`, Text: `#141414`, Borders: `#dcdcdc`

---

## 3. Shapes, Spacing & Elevation

- **Spacing Scale:** `2px`, `8px`, `12px`, `16px`, `20px`, `24px` (4px base grid)
- **Corner Radius Scale:**
  - `sm`: `4px` (checkboxes, micro-badges)
  - `md`: `12px` (buttons, inputs, nav items, small thumbnails)
  - `lg`: `20px` (Editor cards) / `24px` (Creator cards)
  - `full`: `9999px` (pills, switches, avatars, landing CTAs)
- **Elevation & Shadows:**
  - Low: `0 1px 1px 0 rgba(20, 20, 20, 0.15)`
  - Medium Ring: `inset 0 0 0 1px #6e6e6e`
  - Card: `0 2px 2px 0 rgba(20, 20, 20, 0.15)`

---

## 4. Key Component Specs

- **Primary Button:** `#4c6ef5` fill (Cobalt) or `#c6f432` (Landing Lime), `#ffffff` / `#0b0b0c` text, `12px` radius (`999px` on Landing), `40px` height (`8px 24px` padding).
- **Secondary Button:** `#1e1e1e` / `#252525` fill, `1px solid #424242` border, `#f5f5f5` text, `12px` radius, `44px–50px` height.
- **Cards:** `#252525` background, `1px solid #424242` border, `20px–24px` radius, `20px` padding.
- **Sidebar Shell:** Fixed `240px` desktop rail (`76px` collapsed), `1px solid #424242` right hairline, `64px` sticky top header bar.
- **Clip Submitted Animation:** Vertical `9:16` frame (`#F4EFE4` stroke) + `#C6F432` pop circle + `#0B0B0C` animated checkmark + 2-note Web Audio triangle chime (`659.25Hz` -> `987.77Hz`).

---

## 5. Source Stylesheets
- [landing.css](file:///c:/Users/Prathamesh/Desktop/gits/OutClipped/OutClipped/frontend/src/styles/landing.css)
- [creator-theme.css](file:///c:/Users/Prathamesh/Desktop/gits/OutClipped/OutClipped/frontend/src/styles/creator-theme.css)
- [editor-theme.css](file:///c:/Users/Prathamesh/Desktop/gits/OutClipped/OutClipped/frontend/src/styles/editor-theme.css)
