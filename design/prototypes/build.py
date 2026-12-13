"""Builds the self-contained prototype pages: inlines fonts and draws the plan profile."""
import base64, pathlib, sys
fonts = pathlib.Path(sys.argv[1])
here = pathlib.Path(__file__).parent
def font(pkg):
    return base64.b64encode((fonts / pkg / "files" / f"{pkg}-latin-wght-normal.woff2").read_bytes()).decode()

# Plan profile for Roadbook: blocks of the 21 weeks to event day, readiness at the end of each.
blocks = [("Base", 4, 66), ("Build", 4, 74), ("Easy week", 1, 74), ("Build", 5, 83), ("Peak", 4, 89), ("Taper", 3, 88)]
W, H, top, base, lo, hi = 1000, 300, 30, 250, 50, 95
y = lambda s: base - (s - lo) / (hi - lo) * (base - top)
def colour(rate):
    return "#3E8E5A" if rate < 0.6 else "#E9B200" if rate < 1.6 else "#E2711D" if rate < 1.9 else "#C62828"
x, score, weeks, parts = 0.0, 61, sum(b[1] for b in blocks), []
for name, wk, end in blocks:
    w = wk / weeks * W
    rate = (end - score) / wk
    parts.append(f'<polygon points="{x:.1f},{base} {x:.1f},{y(score):.1f} {x+w:.1f},{y(end):.1f} {x+w:.1f},{base}" fill="{colour(rate)}"/>')
    parts.append(f'<line x1="{x+w:.1f}" y1="{y(end):.1f}" x2="{x+w:.1f}" y2="{base}" stroke="#E8ECEF" stroke-width="2"/>')
    label = f"+{end-score}" if end > score else ("level" if end == score else "fresh legs")
    parts.append(f'<text x="{x+w/2:.1f}" y="{base-12}" text-anchor="middle" class="pf-in">{label}</text>')
    parts.append(f'<text x="{x+w/2:.1f}" y="{base+22}" text-anchor="middle" class="pf-name">{name}</text>')
    parts.append(f'<text x="{x+w/2:.1f}" y="{base+40}" text-anchor="middle" class="pf-wk">{wk} week{"s" if wk>1 else ""}</text>')
    x, score = x + w, end
profile = "\n".join(parts)

for name, subs in {
    "roadbook": {"FONT_A": font("overpass"), "PROFILE": profile, "Y_NOW": f"{y(61):.1f}", "Y_END": f"{y(88):.1f}"},
    "dossard": {"FONT_A": font("big-shoulders"), "FONT_B": font("instrument-sans")},
    "capability": {"FONT_A": font("overpass")},
}.items():
    html = (here / f"{name}.src.html").read_text()
    for k, v in subs.items():
        html = html.replace("{{" + k + "}}", v)
    (here / f"{name}.html").write_text(html)
    print(name, len(html) // 1024, "KB")
