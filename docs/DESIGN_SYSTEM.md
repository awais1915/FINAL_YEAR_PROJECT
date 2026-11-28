# Design system (blue sidebar kept; layout inspired by the Akademi reference)

* **Layout**: blue navy sidebar (`bg-navy`) with rounded active pill, sticky top bar (page title, full-screen, notifications bell with live unread count, theme, avatar, sign out), soft blue-grey page background, rounded-2xl cards with soft shadow, live **right panel** on dashboards (upcoming meetings, notifications, announcements: real data, empty states).
* **Buttons (semantic, automatic)**: write `<Button>Approve</Button>`; the tone is inferred from the label (`components/ui/button.tsx`).
  blue = main action · green = approve/accept/complete/submit/verify/publish/admit/confirm · red = delete/reject/remove/decline/end meeting/cancel meeting · orange = return/reopen/withdraw/archive · purple = AI (labels with "AI", Regenerate, Why this match) · grey outline = cancel/close/back/secondary. Pass `variant=` to override.
* **Charts** (`components/charts.tsx`): palette blue, green, purple, orange, teal, pink; bars/lines animate on entry; all motion is disabled by `prefers-reduced-motion`; empty states everywhere; data comes only from the API.
* **Meeting room**: separate dark identity (deep black/charcoal/navy, green = mic/camera on, purple = screen share, blue = selected panels, red = leave/end).
* **Dialogs and feedback**: `ConfirmDialog`/`PromptDialog`/`Modal` (no browser alerts), inline flash messages, loading skeletons, empty and error states.
* **Chatbot UI**: safe Markdown (never raw HTML), code blocks with copy, per-reply copy, regenerate, timestamps, typing indicator, rate-limit message.
