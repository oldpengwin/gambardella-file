# The Gambardella File — public evidence edition

A static public reading edition of a case record: the 2026 sex-offence indictment, the KAIST government-money dispute, the labour rulings, the retaliation claims and the 17 December 2026 dead-man switch.

**Live site:** https://oldpengwin.github.io/gambardella-file/

## What is here

- `index.html` — overview, docket, five threads, money flow, public reversal and report entry points.
- `timeline.html` — pan-and-zoom three-rail canvas: the complainant, the money and the lab, and the state and the public share one time X axis. 44 events; scroll-wheel zoom, drag from anywhere, minimap and year jumps.
- `timeline-list.html` — the accessible list view with the six thread filters, search, source chips and report links.
- `evidence.html` — 30 sources, grades, what each establishes and the report sections it corroborates. Every source has a direct Google Drive file link.
- `stringboard.html` — all 30 proof documents pinned to five report clusters with red threads to the subject; pan-and-zoom canvas.
- `map.html` — the red-thread person map with clickable nodes, 26 proof links and the key-person list.
- `report.html` — the 25-page public edition embedded with a section rail.
- `method.html` — acquisition, grades, the Drive archive and limits.
- `report.pdf` — the public report. The complainant is N.Y.; the unredacted source files are linked from the evidence page and the stringboard.
- `map.png` / `map.pdf` — the public proof map.
- `assets/assistant.js` / `assets/assistant-worker.js` / `assets/assistant.css` — the Ask the file reading assistant, present on every page. It retrieves the site's own record, then lets a 360M SmolLM2 model write a short reading from the retrieved passages. Each answer also carries the exact quoted record, the source cards, the report section and the timeline entry.
- `assets/data.json` — machine-readable site data.
- `fonts/` — self-hosted OFL fonts and licences.

## Publication

Published from the `main` branch at the repository root through GitHub Pages. No GitHub Actions workflow is present; the site is committed as static files and Pages is configured on the branch. The repository contains only the public edition, not the private evidence archive.

## Privacy

The public report refers to the complainant as N.Y. and withholds her name, image and contact details. The site links all 30 unredacted source files on Google Drive, including the indictment, defence filings, DM screenshots, passport/phone material and party compilations. The repository itself does not host those raw files; the links open the public Drive archive. The Drive files can identify the complainant.

The Ask the file assistant runs entirely in the browser. Questions are not posted to this repository or to any API; the search, the quoted record and the citation links are local. On a capable desktop browser it prefetches the 360M model after the page settles and caches it; on save-data or low-memory devices it waits until the panel is opened. The model and tokenizer weights come from Hugging Face, and the Transformers.js runtime comes from jsDelivr. The assistant is explicitly told to refer to the complainant only as N.Y. and to refuse requests to identify her, generate sexual content involving a minor, or produce private contact details.

The page scoring the model reading is deliberately conservative: a reading that adds an unsupported number, count or ordinal, repeats a sentence, presents a title-in-full contested claim as a finding, or uses assertion language (proves/guilty/convicted) the record does not make is discarded. The page then shows the record itself and its links. The check is a heuristic, not a guarantee; the quoted source and report link are the evidence a reader should check.

## Design

The reading surface extends the report and case-board identity: ink masthead, paper ground, one red thread, Public Sans 500 for the record, Libre Caslon Text for the display voice and Red Hat Mono for evidence labels. Fonts are self-hosted; the site has no analytics. The optional assistant adds two third-party downloads — Transformers.js from jsDelivr and the SmolLM2-360M-Instruct weights from Hugging Face — and no other external script.
