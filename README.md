# SHALIM website (shalim.world)

Source code for the SHALIM / The Madrid Collection website, <https://shalim.world>.

This is a static site (`index.html`, `privacy/index.html`, `assets/`) plus one Netlify Function, `netlify/functions/send-priority-access.mjs`, which handles the Priority Access sign-up form.

## Deployment

- Hosted on **Netlify**.
- Production site: `glittery-madeleine-4c896c` (serves shalim.world).
- Preview site: `shalim-preview` (used to review changes before they go live).
- Deploys are **manual for now** (uploaded to Netlify by hand or with the Netlify CLI). This repository is not yet connected to Netlify continuous deployment.
- `netlify.toml` publishes the site root (`.`) and serves functions from `netlify/functions`.

## Deploying

This repository deploys to the Netlify site `glittery-madeleine-4c896c` (shalim.world) from `main`. Netlify builds into `dist`, so the README, tests, notes, and function source are not published. The function in `netlify/functions` needs `RESEND_API_KEY` set in Netlify environment variables; never commit it.

## Priority Access function

`netlify/functions/send-priority-access.mjs` runs when someone submits the Priority Access form. It:

1. sends a notification email through **Resend**; and
2. submits the entry to **HubSpot** through the Forms API v3, portal `247541836`, form `47d0bce7-bc92-4487-aeb5-377cff2f427a` ("SHALIM Priority Access / Signup"). The submission records shalim.world as the page it came from, and includes name, email, and the optional country, collection of interest, preferred language and marketing consent fields.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Resend API key used to send the notification email. Set in Netlify environment variables; never commit its value. |

The HubSpot Forms v3 submission endpoint is public and needs no token.

## Tests

`tests/spa-test.mjs` is a small local test for the Priority Access function (run with `node tests/spa-test.mjs`).

## Review process

Vero reviews site changes on the preview site (`shalim-preview`) before they are deployed to the live site.
