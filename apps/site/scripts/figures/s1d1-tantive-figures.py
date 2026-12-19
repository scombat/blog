# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Draw the four figures of the article "Servir un modèle de décision sous contrainte de latence".

The admission and long-prompt figures are worked examples; the saturation and Gaussian figures are computed here from
the constants below, which come from s1d1-tantive (tier bounds of `tiers.py`, sigma of the small variant's
`variant.json`, window and overlap of `docs/configuration.md`).

Usage, from the repository root:
    uv run apps/site/scripts/figures/s1d1-tantive-figures.py \
        apps/site/src/content/articles/fr/servir-un-modele-de-decision
"""
import math
import sys
from pathlib import Path

W = 680
FONT = "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
INK, MUTED, GRID, AXIS = "#1f1f1f", "#666666", "#e3e3e3", "#b0b0b0"
BLUE, GREY, ORANGE = "#257de0", "#8a8a8a", "#f47230"
LIGHT_BLUE, LIGHT_GREY = "#cfe2f9", "#e9e9e9"

DEADLINE_MS = 800
WINDOW, USEFUL, OVERLAP = 1024, 1022, 64
SCORE, SIGMA = 0.485, 0.1094
TIERS = [("TRIVIAL", 0.2), ("LOW", 0.4), ("MEDIUM", 0.6), ("HIGH", 0.75), ("EXPERT", 1.0)]
INT16_MAX = 2**15 - 1


def fr(x: float, digits: int = 1) -> str:
    return f"{x:.{digits}f}".replace(".", ",").replace("-", "−")


def thousands(x: int) -> str:
    return f"{x:,}".replace(",", " ")


def n(x: float) -> str:
    return f"{x:.1f}".rstrip("0").rstrip(".")


def svg(height: int, body: list[str]) -> str:
    head = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {height}" width="{W}" height="{height}" '
        f'font-family="{FONT}" font-size="12">\n<rect width="{W}" height="{height}" fill="#ffffff"/>\n'
    )
    return head + "\n".join(body) + "\n</svg>\n"


def box(x: float, y: float, w: float, h: float, fill: str, stroke: str = "none") -> str:
    return f'<rect x="{n(x)}" y="{n(y)}" width="{n(w)}" height="{n(h)}" rx="3" fill="{fill}" stroke="{stroke}"/>'


def text(x: float, y: float, s: str, fill: str = INK, anchor: str = "start", weight: str = "") -> str:
    w = f' font-weight="{weight}"' if weight else ""
    return f'<text x="{n(x)}" y="{n(y)}" text-anchor="{anchor}" fill="{fill}"{w}>{s}</text>'


def admission() -> str:
    """Two requests of the same size met by two queue states: predicted work against the deadline."""
    x0, x1, lo, hi = 150, 590, 0, 1000
    scale = lambda v: x0 + (v - lo) / (hi - lo) * (x1 - x0)
    cases = [
        ("Admise", [("reste de la passe en cours", 120, GREY), ("file", 290, LIGHT_GREY), ("nouvelle", 210, BLUE)]),
        ("Refusée : 503", [("reste de la passe en cours", 180, GREY), ("file", 590, LIGHT_GREY), ("nouvelle", 210, ORANGE)]),
    ]
    top, gap, h = 62, 78, 26
    bottom = top + gap * len(cases) - 30
    body = []
    for v in range(0, 1001, 200):
        x = scale(v)
        body.append(f'<line x1="{n(x)}" y1="{top - 20}" x2="{n(x)}" y2="{bottom}" stroke="{GRID}"/>')
        body.append(text(x, bottom + 18, f"{v} ms", MUTED, "middle"))
    limit = scale(DEADLINE_MS)
    body.append(f'<line x1="{n(limit)}" y1="{top - 30}" x2="{n(limit)}" y2="{bottom}" stroke="{ORANGE}" stroke-width="1.5" stroke-dasharray="5 4"/>')
    body.append(text(limit + 6, top - 22, f"délai : {DEADLINE_MS} ms", ORANGE))
    for i, (label, parts) in enumerate(cases):
        y = top + gap * i
        body.append(text(x0 - 12, y + 17, label, INK, "end", "600"))
        start = 0
        for name, cost, color in parts:
            body.append(box(scale(start), y, scale(start + cost) - scale(start) - 1.5, h, color))
            ink = "#ffffff" if color in (BLUE, ORANGE, GREY) else INK
            if name == "reste de la passe en cours":
                body.append(text(scale(start) + 2, y - 6, name, MUTED))
            else:
                body.append(text(scale(start + cost / 2), y + 17, name, ink, "middle"))
            start += cost
        body.append(text(scale(start) + 8, y + 17, f"{start} ms", parts[-1][2], "start", "600"))
    body.append(text((x0 + x1) / 2, bottom + 40, "Travail prédit avant la réponse de la nouvelle requête (exemple)", MUTED, "middle"))
    return svg(bottom + 54, body)


def long_prompts() -> str:
    """What each policy reads of a 3 000-token prompt."""
    total = 3000
    x0, x1 = 120, 620
    scale = lambda v: x0 + v / total * (x1 - x0)
    h, top, gap = 22, 44, 50
    body = [text(x0 - 12, top + 15, "Prompt", INK, "end", "600")]
    for name, a, b, color in [("consigne", 0, 150, GREY), ("logs", 150, 2850, LIGHT_GREY), ("question", 2850, total, GREY)]:
        body.append(box(scale(a), top, scale(b) - scale(a) - 1.5, h, color))
        body.append(text(scale((a + b) / 2), top - 7, name, MUTED, "middle"))
    step = USEFUL - OVERLAP
    starts = list(range(0, total - OVERLAP, step))
    policies = [
        ("head", [(0, USEFUL)], f"{thousands(USEFUL)} premiers tokens"),
        ("head_tail", [(0, USEFUL // 2), (total - USEFUL // 2, total)], f"{USEFUL // 2} premiers et {USEFUL // 2} derniers"),
        ("chunks", [(s, min(s + USEFUL, total)) for s in starts], f"{len(starts)} fenêtres, chevauchement de {OVERLAP} tokens"),
    ]
    for i, (name, spans, note) in enumerate(policies):
        y = top + gap * (i + 1) + 8
        body.append(f'<text x="{x0 - 12}" y="{y + 15}" text-anchor="end" fill="{INK}" font-family="ui-monospace, Menlo, monospace">{name}</text>')
        body.append(box(x0, y, x1 - x0 - 1.5, h, "#ffffff", GRID))
        for j, (a, b) in enumerate(spans):
            dy = (j % 2) * 4 if name == "chunks" else 0
            body.append(box(scale(a), y + dy, scale(b) - scale(a) - 1.5, h - (4 if name == "chunks" else 0), BLUE, "#ffffff"))
        body.append(text(x1, y + h + 14, note, MUTED, "end"))
    bottom = top + gap * 4 + 8
    body.append(text((x0 + x1) / 2, bottom + 16, f"En bleu : ce que le modèle lit d'un prompt de {thousands(total)} tokens (fenêtre de {thousands(WINDOW)})", MUTED, "middle"))
    return svg(bottom + 30, body)


def saturation() -> str:
    """The worst case of two u8 x s8 products against a signed 16-bit integer, before and after reduce_range."""
    x0, x1, hi = 190, 600, 70000
    scale = lambda v: x0 + v / hi * (x1 - x0)
    rows = [
        ("Poids sur 8 bits", 255 * 127 * 2, "255 × 127 + 255 × 127", ORANGE, "sature"),
        ("Poids sur 7 bits", 255 * 64 * 2, "255 × 64 + 255 × 64", BLUE, "tient"),
    ]
    top, gap, h = 64, 62, 24
    bottom = top + gap * len(rows) - 24
    body = []
    for v in range(0, hi + 1, 10000):
        x = scale(v)
        body.append(f'<line x1="{n(x)}" y1="{top - 20}" x2="{n(x)}" y2="{bottom}" stroke="{GRID}"/>')
        body.append(text(x, bottom + 18, thousands(v), MUTED, "middle"))
    limit = scale(INT16_MAX)
    body.append(f'<line x1="{n(limit)}" y1="{top - 32}" x2="{n(limit)}" y2="{bottom}" stroke="{INK}" stroke-width="1.5" stroke-dasharray="5 4"/>')
    body.append(text(limit + 6, top - 24, f"entier signé de 16 bits : {thousands(INT16_MAX)}", INK))
    for i, (label, value, formula, color, verdict) in enumerate(rows):
        y = top + gap * i
        body.append(text(x0 - 12, y + 10, label, INK, "end", "600"))
        body.append(text(x0 - 12, y + 25, formula, MUTED, "end"))
        body.append(box(x0, y, scale(value) - x0, h, color))
        body.append(text(scale(value) + 8, y + 16, f"{thousands(value)} : {verdict}", color, "start", "600"))
    body.append(text((x0 + x1) / 2, bottom + 40, "Pire somme de deux produits activation × poids", MUTED, "middle"))
    return svg(bottom + 54, body)


def cdf(z: float) -> float:
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def gaussian() -> str:
    """The bell of width sigma centred on the score, cut by the tier bounds."""
    x0, x1, base, peak_h = 50, 640, 250, 170
    scale = lambda v: x0 + v * (x1 - x0)
    pdf = lambda v: math.exp(-0.5 * ((v - SCORE) / SIGMA) ** 2)
    curve = lambda v: base - pdf(v) * peak_h
    bounds = [0.0] + [b for _, b in TIERS]
    edges = [cdf((b - SCORE) / SIGMA) for _, b in TIERS[:-1]]
    masses = [b - a for a, b in zip([0.0, *edges], [*edges, 1.0], strict=True)]
    best = max(range(len(TIERS)), key=lambda i: masses[i])
    body = []
    for i, (name, _) in enumerate(TIERS):
        a, b = bounds[i], bounds[i + 1]
        steps = max(2, int((b - a) * 200))
        pts = [(scale(a + (b - a) * k / steps), curve(a + (b - a) * k / steps)) for k in range(steps + 1)]
        path = f"M{n(scale(a))},{base} " + " ".join(f"L{n(x)},{n(y)}" for x, y in pts) + f" L{n(scale(b))},{base} Z"
        body.append(f'<path d="{path}" fill="{BLUE if i == best else LIGHT_BLUE}"/>')
        mid = scale((a + b) / 2)
        weight = "600" if i == best else ""
        body.append(text(mid, base + 34, name, INK, "middle", weight))
        body.append(text(mid, base + 50, f"{fr(masses[i] * 100)} %", BLUE if i == best else MUTED, "middle", weight))
    for b in bounds:
        x = scale(b)
        body.append(f'<line x1="{n(x)}" y1="{base - peak_h - 14}" x2="{n(x)}" y2="{base}" stroke="{AXIS}" stroke-dasharray="3 3"/>')
        body.append(text(x, base + 16, fr(b, 2).rstrip("0").rstrip(",") or "0", MUTED, "middle"))
    body.append(f'<line x1="{x0}" y1="{base}" x2="{x1}" y2="{base}" stroke="{AXIS}" stroke-width="1.5"/>')
    sx = scale(SCORE)
    body.append(f'<line x1="{n(sx)}" y1="{base - peak_h - 8}" x2="{n(sx)}" y2="{base}" stroke="{INK}" stroke-width="1.5"/>')
    body.append(text(sx + 6, base - peak_h - 12, f"score {fr(SCORE, 3)}", INK))
    body.append(text(x1, 20, f"σ = {fr(SIGMA, 4)}", MUTED, "end"))
    body.append(text((x0 + x1) / 2, base + 74, "Score de complexité et probabilité de chaque palier", MUTED, "middle"))
    return svg(base + 88, body)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    figures = {
        "controle-admission.svg": admission(),
        "prompts-longs.svg": long_prompts(),
        "saturation-int8.svg": saturation(),
        "score-probabilites.svg": gaussian(),
    }
    for name, content in figures.items():
        (out / name).write_text(content, encoding="utf-8")
        print(out / name)


if __name__ == "__main__":
    main()
