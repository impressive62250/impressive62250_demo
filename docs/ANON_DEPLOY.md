# Anonymous deployment checklist (rebuttal demo)

Use a **dedicated GitHub account** not linked to authors (no university email, no real name in profile).

## 1. Prepare repo locally

```bash
git init
git add .
git commit -m "Initial LR-VDCF web viewer demo"
```

Ensure `git config user.name` / `user.email` use the anonymous account’s noreply address before committing.

## 2. Create anonymous GitHub repo

1. Log in to the anonymous GitHub account
2. New public repository (do not add README on GitHub if files exist locally)

```bash
git remote add origin git@github.com:<ANON_USER>/<repo-name>.git
git branch -M main
git push -u origin main
```

## 3. Enable GitHub Pages

1. Repo **Settings → Pages**
2. **Build and deployment → Source:** **GitHub Actions**
3. Push to `main` or re-run **Deploy GitHub Pages**

Live URL: `https://<ANON_USER>.github.io/<repo-name>/`

If Actions fails with `Get Pages site failed`, enable Pages first, then re-run the workflow.

## 4. Double-blind hygiene

- [ ] No author names, emails, or machine paths in commits, README, HTML, or scripts
- [ ] Commit email is the anonymous account noreply address only
- [ ] Do not link from the public paper repo or author homepages during review
- [ ] Rebuttal text: *"Anonymous interactive demo: https://..."*

## 5. Rebuttal one-liner (English)

> We provide an anonymous browser demo that loads the **compact LR-VDCF transmission asset** (~13–15 MB PLY + shared MLP weights) and performs **batched view-dependent color inference in WebGPU** at playback time, without offline SH bake or a large SH3 working set.

## 6. Optional: reduce repo size

Ship only one or two small built-in scenes (e.g. ~13 MB) and remove others from `assets/` if upload bandwidth is a concern.
