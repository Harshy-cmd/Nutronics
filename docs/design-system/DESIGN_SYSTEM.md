# Nutronics Design System — Atelier Clinical

**Concept:** *Atelier Clinical* pairs the editorial clarity of a modern medical journal with the precision of a diagnostic instrument. Deep Midnight Aubergine (`#1D1628`) anchors typography and clinical headers against Warm Ivory Parchment (`#FAF7F2`) surfaces, Saffron-Marigold (`#C25314`) directs primary actions, Botanical Sage (`#1E6F50`) is reserved strictly for semantic "in range / done" states, and Signal Crimson (`#C9312B`) is isolated exclusively for SOS and critical safety alerts.

---

## 1. Color Contrast & Theme Matrix

| Token | Light Hex | Contrast vs Surface | Dark Hex | Contrast vs Dark Surface | Usage Rule |
|---|---|---|---|---|---|
| `--nx-canvas` | `#FAF7F2` | Base canvas | `#120E19` | Base canvas | Page paper background |
| `--nx-surface` | `#FFFFFF` | Elevated card | `#1B1626` | Elevated card | Cards, drawers, modals |
| `--nx-ink` | `#1D1628` | 15.1:1 vs `#FAF7F2` | `#F5F1EA` | 14.9:1 vs `#1B1626` | Headings, hero metrics |
| `--nx-ink-muted` | `#5A5069` | 6.9:1 vs `#FAF7F2` | `#AFA4BF` | 6.6:1 vs `#1B1626` | Captions, metadata (>= 12.5px) |
| `--nx-accent` | `#C25314` | 4.8:1 vs `#FFFFFF` | `#F08743` | 7.4:1 vs `#120E19` | Primary CTAs, active tabs |
| `--nx-success` | `#1E6F50` | 6.2:1 vs `#E6F3EC` | `#56C296` | 7.6:1 vs `#142C22` | Semantic "in range / done / approved" only |
| `--nx-warning` | `#9A5B06` | 5.2:1 vs `#FDF2DC` | `#F0B44A` | 8.2:1 vs `#2F2311` | Needs review, caution thresholds |
| `--nx-sos` | `#C9312B` | 5.3:1 vs `#FFFFFF` | `#F0645E` | 5.6:1 vs `#1B1626` | SOS Emergency & critical medical alerts only |

## 2. Typography Pairing
- **Display & Hero Numerals:** `Fraunces` (opsz 9..144, tabular-nums for metrics)
- **Interface Sans:** `Plus Jakarta Sans` (minimum body `15–16px`, minimum caption `12.5px / 0.78125rem`)
- **Clinical Mono:** `JetBrains Mono` (timestamps, IDs, mg/dL, config keys, editorial index numerals `01`–`04`)
- **Accessibility Scaling:** `--base-size` controlled live via `A` (`16px`), `A+` (`18px`), `A++` (`20px`) plus High Contrast mode and Light/Dark toggle.

## 3. Portal Personalities (Shared Family, Distinct Temperament)
1. **Landing & Auth:** Editorial magazine pacing, split-screen role briefings, live interactive product preview.
2. **Patient Portal (`.app-shell`):** Warm Ivory, generous breathing room, saffron highlights, bottom mobile dock (`<= 760px`) with thumb-reachable SOS.
3. **Doctor Portal (`.doc-shell`):** Slate-Ivory `#F4F2EE` (or `#110E17` dark), Midnight Aubergine clinical header, crisp 1px table rules, normal-range chart bands.
4. **Admin Portal (`.admin-shell`):** Control-room warm stone `#EFECE6` (or `#0D0B12` dark), compact telemetry tiles, live sync pulse, tabular audit feeds.

## 4. Route Map
- `/` — Editorial Landing
- `/auth`, `/auth/register`, `/doctor/login`, `/admin/login`, `/auth/forgot-password`, `/auth/reset-password` — Split-screen Authentication & Recovery
- `/patient/home`, `/patient/diet`, `/patient/reminders`, `/patient/progress`, `/patient/assistant`, `/patient/records`, `/patient/profile` — Patient Portal
- `/doctor/dashboard`, `/doctor/patients/:id`, `/doctor/verification`, `/doctor/guidelines` — Doctor Workspace
- `/admin/dashboard`, `/admin/users`, `/admin/config` — Admin Platform
- `/dev/components` (dev only) — Component & Design System Catalog
