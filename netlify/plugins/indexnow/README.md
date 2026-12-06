# IndexNow (Bing + other engines)

Every **production** Netlify deploy pings [IndexNow](https://www.indexnow.org/) with the
page URLs that changed in that deploy. One ping to `api.indexnow.org` is shared with every
participating engine — **Bing**, Yandex, Seznam, Naver, etc.

## How it works

- **Key file:** `/f2f748bf7e78a318040f1007705fe0ad.txt` (served at the site root). Its
  contents are the key `f2f748bf7e78a318040f1007705fe0ad`. Engines fetch this file to
  verify we own the domain before trusting our submissions.
- **Plugin:** this local Netlify Build plugin (`netlify/plugins/indexnow`, registered in
  `netlify.toml`). On `onSuccess` of a **production** deploy it runs
  `git diff --name-only $CACHED_COMMIT_REF $COMMIT_REF`, maps the changed repo files to
  their canonical `https://say-salon.com/...` URLs (including blog atoms generated from
  `content/answers/*.md`), and POSTs them to `https://api.indexnow.org/indexnow`.
- Deploy previews and branch deploys are **skipped**. Any failure is logged but never
  fails the deploy. If there is no previous deploy to diff against, it skips (so it never
  resubmits the whole site).

## Verify it in Bing Webmaster Tools

1. Sign in to [Bing Webmaster Tools](https://www.bing.com/webmasters) for `say-salon.com`.
2. Open **IndexNow** in the left menu (under *Configure My Site* / *Submit URLs*).
3. After the next production deploy that changes a page, check:
   - the key file is reachable: open `https://say-salon.com/f2f748bf7e78a318040f1007705fe0ad.txt`
     in a browser — it must return the key string;
   - the **IndexNow** page lists the submitted URLs with their submission date and status
     (Bing shows recent IndexNow submissions and whether the key was validated).
4. You can also confirm from the Netlify **deploy log**: the plugin prints a line like
   `IndexNow: submitted N URL(s) — HTTP 200`.

## Rotating the key

Generate a new key (8–128 hex chars), rename the root `.txt` file to `<newkey>.txt` with the
new key as its contents, and update `KEY`/`KEY_LOCATION` in `index.js`.
