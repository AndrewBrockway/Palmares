# Design prototypes

Two visual directions for Palmarès, each a self-contained HTML file with three screens (Home, Events, Palmarès; use the nav to switch). Figures are sample data.

- `roadbook.html`: road signage and climb profiles. The training plan is drawn as a climb.
- `dossard.html`: the race number. Readiness is the number on your bib.
- `capability.html`: one screen in the Roadbook style. It shows current capability against what an event demands. The route profile is shaded by how far your recent riding reaches, with two charts below on a shared time axis (longest ride with credit fade, and training load), each projected to event day. Numbers follow `src/lib/readiness/engine.ts`.

Edit the `.src.html` files and run `python3 build.py <path to @fontsource-variable>` to inline the fonts (Overpass, Big Shoulders, Instrument Sans, all SIL Open Font License).

Layout references from 21st.dev: Event Countdown Card (countdown units) and Milestone Timeline (dated rail).
