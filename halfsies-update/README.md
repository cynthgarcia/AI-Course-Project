# Halfsies: mark each payment separately

Replaces the "Fastest way to settle" list, which combined everyone's balances and rerouted
payments (so Becca could be told to pay Scott without sharing any expense with them).

## What changed
- **Balances tab → "Who owes what, item by item".** One card per pair of people, listing only
  the expenses they actually shared. Each line has its own **Mark paid** / **Undo**.
  "Just mine" / "Everyone" filter; paid items are hidden behind "Show paid items".
- **Expense detail sheet** shows "Paid back to <payer>?" with a Mark paid button per person.
- **Expenses list** shows "✓ paid back" on your share once it's paid.
- No server changes. "Mark paid" records an ordinary payment for that item's exact amount.
  Existing payments are matched to items by person pair and amount, so the £133.25 Airbnb
  payments already recorded show as paid.

## Files
- `app.js`, `styles.css`: the full updated files (drop-in replacements).
- `*.diff`: changes against the live versions.

## Deploying
Replace `app.js` and `styles.css` in the Halfsies project and redeploy the way you usually do.
Don't drag-and-drop only these static files onto Netlify: that publishes a deploy without the
`/api` backend, and the app would stop loading groups.
