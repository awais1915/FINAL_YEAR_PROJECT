# Project rules

1. **Responsive everywhere.** Every screen must work on mobile (360 px and up), tablet and laptop/desktop. Use
   Tailwind mobile-first classes (`sm:`, `md:`, `lg:`). Tables need horizontal scroll or a card layout on small
   screens, and tap targets must be at least 40 px. Check new screens at 360, 768 and 1280 px before calling them done.
2. **No secrets in code.** Secrets live in `backend/.env` (git-ignored); `.env.example` holds placeholders.
3. **AI is decision support only.** Match scores are not a hiring probability and final placement stays with humans.
4. **Microsoft SSO is not operational** until CUST IT provides tenant and client credentials.
5. **Demo data is synthetic** and labelled as such.
6. **A feature is complete only after it has been tested.**

