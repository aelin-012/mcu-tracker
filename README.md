# Watch Ledger — MCU Tracker

A checklist for watching the MCU in release order, with a check per film/short
and per TV episode. Pure static site (HTML/CSS/JS, no build step) so it runs
straight on GitHub Pages.

Data comes from the [MCU-Timeline](https://github.com/dispossible/MCU-Timeline)
project's source file, sorted oldest → newest by release date, baked into
`data.js` at build time.

## Deploy it

1. Create a new GitHub repo (public or private — Pages works with either on
   a paid plan; public repos get Pages free).
2. Add these four files to the repo root: `index.html`, `style.css`, `app.js`, `data.js`.
3. Commit and push.
4. In the repo, go to **Settings → Pages**, set **Source** to your default
   branch (root), save.
5. GitHub gives you a URL like `https://<username>.github.io/<repo>/`. Open
   it on both your phone and laptop.

That's it — no server, no build tool, no `npm install`.

## Syncing between devices

Everything you check is saved to `localStorage` on that device immediately,
so it works offline with zero setup. To see the *same* progress on your
phone and laptop, link both to a private GitHub Gist (tap the sync icon,
top right):

1. On [github.com/settings/tokens](https://github.com/settings/tokens?type=beta),
   generate a **fine-grained personal access token** scoped to **Gists:
   Read and write** only (no repo access needed).
2. Paste it into the sync panel and leave **Gist ID** blank — the app
   creates a private Gist for you and fills the ID in.
3. Copy that same token and Gist ID into the sync panel on your other
   device.
4. From then on, checking something pushes to the Gist a couple seconds
   later (or immediately if you switch away/close the tab), and opening the
   app pulls the latest version.

**Worth knowing:** the token is stored in that browser's `localStorage`, not
anywhere else. A fine-grained token scoped only to Gists can't touch your
repos, so the exposure if a device were compromised is limited to this
tracker's data. Don't use a classic token with broad scopes here.

If two devices go offline and both make changes before either syncs, the one
that opens the app *last* will pull and overwrite with whatever's in the
Gist — there's no merge. For a single person tracking their own watch
progress this is rarely an issue in practice, but worth knowing.

## Regenerating `data.js`

If the upstream timeline adds new releases and you want to refresh the list,
the data pipeline was: pull `src/js/data.ts` from the MCU-Timeline repo,
evaluate it to JSON, then group episodes under their show and compute a sort
date. Ask whoever built this for the conversion script if you need to re-run
it, or open an issue-style prompt describing the new entries and it can be
done by hand for a handful of additions.

## Local development

Any static file server works, e.g.:

```
python3 -m http.server 8000
```

then open `http://localhost:8000`. Opening `index.html` directly via
`file://` also works since data is embedded in `data.js` rather than fetched.
