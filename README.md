# number-cards

Dot cards for constructing numbers 0–9.

## Physical cards

Generate a Print & Cut PDF for Silhouette Studio:

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m number_cards
```

## Virtual cards

A static site under `web/` hosts browser games that use the same deck.

- Menu: `web/index.html`
- Flashcards: `web/flashcards/` — name each card before the timer runs out (default 3s, adjustable 1–12s via the in-game control or `?time=5`; the timer can be turned off, or `?timer=off`); three fast hits eliminate a card.
- Assemble: `web/assemble/` — stack palette cards (1–8) onto a build area to match target patterns; Space rotates while dragging; overlapping dots bounce back; then enter the equation.
- Addends: `web/addends/` — for each target, complete a row for every unique two-card addend pair, then enter the equation.
- Free Build: `web/free-build/` — like Assemble targets, but build with any number of cards (no two-card limit); then enter the equation; overlapping dots bounce back.
- Totals: `web/totals/` — each unique addend stack once; name the total number of dots (same timer controls as Equation Flashcards).
- Inside Number: `web/inside-number/` — each unique addend stack once; name either addend.
- Addends (flashcards): `web/addends-flashcards/` — each unique addend stack once; name both addends; matching dots bump on each hit.
- Equation Flashcards: `web/equation-flashcards/` — each unique addend stack (e.g. 5+2 on the 7 card) appears three times with one equation value missing (first addend, second addend, or total); answer 0–9 within the timer (default 3s, 1–12s via the control or `?time=5`; the timer can be turned off, or `?timer=off`); wrong or slow rounds return to the deck.

GitHub Pages deploys from `web/` on every push to `main` (see `.github/workflows/pages.yml`).
After the first successful workflow run, enable **Settings → Pages → Deploy from GitHub Actions** if it is not already selected.
