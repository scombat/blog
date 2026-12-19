# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Draw the figures of the sixth S1D1 episode, on routing with a decision model.

The constants below are the published numbers of the episode:
- tier bounds: `LITELLM_SET` of s1d1-tantive before and after the recalibration (decision note 41);
- capacity curves: accepted answers per tier from the s1d1-bench report `report/base-v1-capacity`
  (`tables/by_reference_tier.csv` and `tables/by_predicted_tier.csv`); the Wilson intervals are recomputed here;
- consumption: shares of one week of routed requests, as given in the article.

Usage, from the repository root:
    uv run apps/site/scripts/figures/s1d1-routing-figures.py <output directory>
"""
import math
import sys
from pathlib import Path

W = 680
FONT = "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
INK, MUTED, GRID, AXIS = "#1f1f1f", "#666666", "#e3e3e3", "#b0b0b0"
BLUE, GREY, ORANGE = "#257de0", "#8a8a8a", "#f47230"
MID_BLUE, LIGHT_GREY = "#7fb2ee", "#e9e9e9"
RAMP = ["#dbe9fb", "#a9cbf4", "#5a9ce8", "#1d63b8"]

SCORE = 0.516
TIER_NAMES = ["SIMPLE", "MEDIUM", "COMPLEX", "REASONING"]
BOUND_SETS = [("Bornes d'origine", [0.50, 0.60, 0.90]), ("Bornes recalées", [0.30, 0.40, 0.75])]

TIERS = ["trivial", "low", "medium", "high"]
SERIES = [("e2b", GREY, "circle"), ("e4b", MID_BLUE, "square"), ("12B", BLUE, "triangle"), ("31B", ORANGE, "diamond")]
REFERENCE = {
    "n": [17, 29, 29, 13],
    "e2b": [15, 16, 13, 1],
    "e4b": [15, 16, 18, 1],
    "12B": [16, 16, 18, 3],
    "31B": [17, 23, 19, 4],
}
PREDICTED = {
    "n": [13, 40, 21, 16],
    "e2b": [10, 29, 4, 2],
    "e4b": [11, 28, 9, 2],
    "12B": [12, 26, 13, 2],
    "31B": [13, 33, 13, 4],
}

CONSUMPTION = [("Requêtes", 76), ("Tokens", 80), ("Dépense", 40)]


def fr(x: float, digits: int = 2) -> str:
    return f"{x:.{digits}f}".replace(".", ",")


def n(x: float) -> str:
    return f"{x:.1f}".rstrip("0").rstrip(".")


def svg(height: int, body: list[str]) -> str:
    head = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {height}" width="{W}" height="{height}" '
        f'font-family="{FONT}" font-size="12">\n<rect width="{W}" height="{height}" fill="#ffffff"/>\n'
    )
    return head + "\n".join(body) + "\n</svg>\n"


def text(x: float, y: float, s: str, fill: str = INK, anchor: str = "start", weight: str = "", size: float = 12) -> str:
    w = f' font-weight="{weight}"' if weight else ""
    z = f' font-size="{n(size)}"' if size != 12 else ""
    return f'<text x="{n(x)}" y="{n(y)}" text-anchor="{anchor}" fill="{fill}"{w}{z}>{s}</text>'


def wilson(k: int, total: int, z: float = 1.96) -> tuple[float, float]:
    p = k / total
    d = 1 + z * z / total
    centre = (p + z * z / (2 * total)) / d
    half = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / d
    return max(0.0, centre - half), min(1.0, centre + half)


def marker(shape: str, x: float, y: float, color: str, fill: str | None = None) -> str:
    style = f'fill="{fill or color}" stroke="{color}" stroke-width="1.5"'
    if shape == "circle":
        return f'<circle cx="{n(x)}" cy="{n(y)}" r="4" {style}/>'
    if shape == "square":
        return f'<rect x="{n(x - 3.6)}" y="{n(y - 3.6)}" width="7.2" height="7.2" {style}/>'
    if shape == "triangle":
        return f'<path d="M{n(x)},{n(y - 4.8)} L{n(x + 4.6)},{n(y + 3.6)} L{n(x - 4.6)},{n(y + 3.6)} Z" {style}/>'
    return f'<path d="M{n(x)},{n(y - 5)} L{n(x + 4.6)},{n(y)} L{n(x)},{n(y + 5)} L{n(x - 4.6)},{n(y)} Z" {style}/>'


def bounds() -> str:
    """One score, two sets of tier bounds: the tier it falls in changes."""
    x0, x1, h = 30, 650, 30
    scale = lambda v: x0 + v * (x1 - x0)
    body = []
    y = 58
    for title, cuts in BOUND_SETS:
        edges = [0.0, *cuts, 1.0]
        tier = next(i for i in range(4) if SCORE <= edges[i + 1])
        body.append(text(x0, y - 26, title, INK, "start", "600", 13))
        body.append(text(x1, y - 26, f"palier rendu : {TIER_NAMES[tier]}", INK, "end", "600", 13))
        for i, name in enumerate(TIER_NAMES):
            a, b = scale(edges[i]), scale(edges[i + 1])
            stroke = f' stroke="{INK}" stroke-width="1.5"' if i == tier else ""
            body.append(f'<rect x="{n(a)}" y="{y}" width="{n(b - a - 1.5)}" height="{h}" rx="3" fill="{RAMP[i]}"{stroke}/>')
            size = 10.5 if b - a >= 70 else 9
            weight = "600" if i == tier else ""
            body.append(text((a + b) / 2, y + h / 2 + 4, name, "#ffffff" if i >= 2 else INK, "middle", weight, size))
        for v in edges:
            label = "0" if v == 0 else "1" if v == 1 else fr(v)
            body.append(text(scale(v), y + h + 16, label, MUTED, "middle", size=11))
        sx = scale(SCORE)
        body.append(f'<path d="M{n(sx - 5)},{y - 12} L{n(sx + 5)},{y - 12} L{n(sx)},{y - 3} Z" fill="{INK}"/>')
        body.append(text(sx + 9, y - 6, f"score {fr(SCORE, 3)}", INK, size=11))
        y += 104
    bottom = y - 104 + h + 16
    body.append(text((x0 + x1) / 2, bottom + 28, f"Le même score de {fr(SCORE, 3)} change de palier quand les bornes changent", MUTED, "middle"))
    return svg(bottom + 42, body)


def tier_axis(body: list[str], x0: float, x1: float, top: float, bottom: float, counts: list[int] | None, labels: bool) -> list[float]:
    for v in (0, 25, 50, 75, 100):
        y = bottom - v / 100 * (bottom - top)
        body.append(f'<line x1="{n(x0)}" y1="{n(y)}" x2="{n(x1)}" y2="{n(y)}" stroke="{AXIS if v == 0 else GRID}"/>')
        if labels:
            body.append(text(x0 - 8, y + 4, f"{v} %", MUTED, "end", size=11))
    pad = 36
    xs = [x0 + pad + i * (x1 - x0 - 2 * pad) / (len(TIERS) - 1) for i in range(len(TIERS))]
    for i, name in enumerate(TIERS):
        body.append(text(xs[i], bottom + 17, name, INK, "middle"))
        if counts:
            body.append(text(xs[i], bottom + 32, f"{counts[i]} prompts", MUTED, "middle", size=10.5))
    return xs


def capacity() -> str:
    """Share of acceptable answers per tier for the four candidates, by reference tier and by predicted tier."""
    top, bottom = 64, 300
    panels = [(52, 336, "Par palier de référence", REFERENCE, True), (376, 660, "Par palier prédit par S1D1", PREDICTED, False)]
    body = []
    for x0, x1, title, data, labels in panels:
        ys = lambda p: bottom - p * (bottom - top)
        body.append(text(x0, top - 22, title, INK, "start", "600", 13))
        xs = tier_axis(body, x0, x1, top, bottom, data["n"], labels)
        lines, marks = [], []
        for j, (name, color, shape) in enumerate(SERIES):
            off = (j - 1.5) * 7
            pts = []
            for i, k in enumerate(data[name]):
                total = data["n"][i]
                lo, hi = wilson(k, total)
                x = xs[i] + off
                body.append(f'<line x1="{n(x)}" y1="{n(ys(lo))}" x2="{n(x)}" y2="{n(ys(hi))}" stroke="{color}" stroke-width="1.5" opacity="0.38"/>')
                pts.append((x, ys(k / total)))
            lines.append(f'<polyline points="{" ".join(f"{n(x)},{n(y)}" for x, y in pts)}" fill="none" stroke="{color}" stroke-width="2"/>')
            marks += [marker(shape, x, y, color) for x, y in pts]
        body += lines + marks
    lx = 150
    for name, color, shape in SERIES:
        body.append(f'<line x1="{lx - 14}" y1="{bottom + 60}" x2="{lx + 14}" y2="{bottom + 60}" stroke="{color}" stroke-width="2"/>')
        body.append(marker(shape, lx, bottom + 60, color))
        body.append(text(lx + 20, bottom + 64, f"Gemma 4 {name}", INK))
        lx += 122
    body.append(text(W / 2, bottom + 90, "Part de réponses acceptables par palier, avec son intervalle de Wilson à 95 % (90 prompts anglais)", MUTED, "middle"))
    return svg(bottom + 104, body)


def reference_vs_predicted() -> str:
    """One panel per candidate: the curve by reference tier against the curve by tier predicted by S1D1."""
    cells = [(52, 336), (376, 660)]
    row_h, top0, plot_h = 196, 52, 120
    body = []
    for j, (name, _, _) in enumerate(SERIES):
        x0, x1 = cells[j % 2]
        top = top0 + (j // 2) * row_h
        bottom = top + plot_h
        ys = lambda p: bottom - p * plot_h
        body.append(text(x0, top - 14, f"Gemma 4 {name}", INK, "start", "600", 13))
        xs = tier_axis(body, x0, x1, top, bottom, None, j % 2 == 0)
        for data, color, dash, fill in [(REFERENCE, GREY, ' stroke-dasharray="5 4"', "#ffffff"), (PREDICTED, BLUE, "", None)]:
            pts = [(xs[i], ys(k / data["n"][i])) for i, k in enumerate(data[name])]
            body.append(f'<polyline points="{" ".join(f"{n(x)},{n(y)}" for x, y in pts)}" fill="none" stroke="{color}" stroke-width="2"{dash}/>')
            body += [marker("circle", x, y, color, fill) for x, y in pts]
    bottom = top0 + row_h + plot_h
    lx = 150
    for label, color, dash, fill in [("palier de référence", GREY, ' stroke-dasharray="5 4"', "#ffffff"), ("palier prédit par S1D1", BLUE, "", None)]:
        body.append(f'<line x1="{lx - 16}" y1="{bottom + 44}" x2="{lx + 16}" y2="{bottom + 44}" stroke="{color}" stroke-width="2"{dash}/>')
        body.append(marker("circle", lx, bottom + 44, color, fill))
        body.append(text(lx + 24, bottom + 48, label, INK))
        lx += 220
    body.append(text(W / 2, bottom + 74, "Part de réponses acceptables de chaque candidat, selon la source du palier", MUTED, "middle"))
    return svg(bottom + 88, body)


def consumption() -> str:
    """Shares of requests, tokens and spend served by the cheaper models and by the most capable one."""
    x0, x1, h, top, gap = 112, 650, 30, 30, 48
    scale = lambda v: x0 + v / 100 * (x1 - x0)
    body = []
    for i, (label, cheaper) in enumerate(CONSUMPTION):
        y = top + i * gap
        body.append(text(x0 - 12, y + h / 2 + 4, label, INK, "end", "600"))
        for a, b, color in [(0, cheaper, GREY), (cheaper, 100, ORANGE)]:
            body.append(f'<rect x="{n(scale(a))}" y="{y}" width="{n(scale(b) - scale(a) - 2)}" height="{h}" rx="3" fill="{color}"/>')
            body.append(text((scale(a) + scale(b)) / 2, y + h / 2 + 4, f"{b - a} %", "#ffffff", "middle", "600"))
    bottom = top + (len(CONSUMPTION) - 1) * gap + h
    lx = x0
    for label, color in [("Modèles moins chers", GREY), ("Modèle le plus capable", ORANGE)]:
        body.append(f'<rect x="{lx}" y="{bottom + 18}" width="12" height="12" rx="2" fill="{color}"/>')
        body.append(text(lx + 18, bottom + 28, label, INK))
        lx += 170
    body.append(text((x0 + x1) / 2, bottom + 58, "232 requêtes routées et 17,37 millions de tokens, une semaine de décembre 2026", MUTED, "middle"))
    return svg(bottom + 72, body)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    figures = {
        "bornes-paliers.svg": bounds(),
        "courbes-capacite.svg": capacity(),
        "reference-et-prediction.svg": reference_vs_predicted(),
        "repartition-consommation.svg": consumption(),
    }
    for name, content in figures.items():
        (out / name).write_text(content, encoding="utf-8")
        print(out / name)


if __name__ == "__main__":
    main()
