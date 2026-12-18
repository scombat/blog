# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Draw the four figures of the article "Évaluer un modèle de décision".

The numbers are read from the tables of the s1d1-bench report (base-v1), never typed here.

Usage, from the repository root:
    uv run apps/site/scripts/figures/s1d1-bench-figures.py \
        <s1d1-bench>/report/base-v1/tables \
        apps/site/src/content/articles/fr/evaluer-un-modele-de-decision
"""
import csv
import sys
from pathlib import Path

W = 680
FONT = "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
INK, MUTED, GRID, AXIS = "#1f1f1f", "#666666", "#e3e3e3", "#b0b0b0"
BLUE, GREY, ORANGE = "#257de0", "#8a8a8a", "#f47230"


def rows(tables: Path, name: str) -> list[dict]:
    with (tables / name).open(newline="") as f:
        return list(csv.DictReader(f))


def one(table: list[dict], **where) -> dict:
    found = [r for r in table if all(r[k] == v for k, v in where.items())]
    if len(found) != 1:
        raise SystemExit(f"expected one row for {where}, found {len(found)}")
    return found[0]


def fr(x: float, digits: int = 3) -> str:
    return f"{x:.{digits}f}".replace(".", ",").replace("-", "−")


def n(x: float) -> str:
    return f"{x:.1f}".rstrip("0").rstrip(".")


def svg(height: int, body: list[str]) -> str:
    head = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {height}" width="{W}" height="{height}" '
        f'font-family="{FONT}" font-size="12">\n<rect width="{W}" height="{height}" fill="#ffffff"/>\n'
    )
    return head + "\n".join(body) + "\n</svg>\n"


def x_axis(x0: float, x1: float, lo: float, hi: float, step: float, top: float, bottom: float, digits: int):
    """Vertical grid lines and tick labels; returns the scale function and the SVG parts."""
    scale = lambda v: x0 + (v - lo) / (hi - lo) * (x1 - x0)
    parts, v = [], lo
    while v <= hi + 1e-9:
        x = n(scale(v))
        parts.append(f'<line x1="{x}" y1="{top}" x2="{x}" y2="{bottom}" stroke="{GRID}"/>')
        parts.append(f'<text x="{x}" y="{bottom + 18}" text-anchor="middle" fill="{MUTED}">{fr(v, digits)}</text>')
        v += step
    return scale, parts


def whisker(scale, y: float, value: float, lo: float, hi: float, color: str) -> str:
    a, b, c = n(scale(lo)), n(scale(hi)), n(scale(value))
    return (
        f'<g stroke="{color}" stroke-width="2" stroke-linecap="round">'
        f'<line x1="{a}" y1="{y}" x2="{b}" y2="{y}"/>'
        f'<line x1="{a}" y1="{y - 5}" x2="{a}" y2="{y + 5}"/><line x1="{b}" y1="{y - 5}" x2="{b}" y2="{y + 5}"/></g>'
        f'<circle cx="{c}" cy="{y}" r="5" fill="{color}"/>'
    )


def interval(r: dict, key: str = "qwk") -> tuple[float, float, float]:
    return float(r[key]), float(r[f"{key}_lo"]), float(r[f"{key}_hi"])


def ceiling(tables: Path) -> str:
    table = rows(tables, "ceiling.csv")
    lines = [
        ("Gemma 4 31B", "base-v1-gemma4-cap512", INK),
        ("Qwen3.8 27B", "base-v1-qwen3-cap512", INK),
        ("gpt-oss-20b", "base-v1-gptoss-cap512", INK),
        ("Moyenne des trois", "mean", BLUE),
    ]
    top, gap = 40, 44
    bottom = top + gap * len(lines)
    scale, body = x_axis(190, 560, 0.60, 0.90, 0.05, top - 14, bottom - 14, 2)
    for i, (label, key, color) in enumerate(lines):
        value, lo, hi = interval(one(table, judge=key))
        y = top + gap * i
        weight = ' font-weight="600"' if key == "mean" else ""
        body.append(f'<text x="178" y="{y + 4}" text-anchor="end" fill="{INK}"{weight}>{label}</text>')
        body.append(whisker(scale, y, value, lo, hi, color))
        body.append(f'<text x="572" y="{y + 4}" fill="{color}"{weight}>{fr(value)}</text>')
    body.append(f'<text x="375" y="{bottom + 30}" text-anchor="middle" fill="{MUTED}">QWK contre la médiane des deux autres juges</text>')
    return svg(bottom + 44, body)


def paired(tables: Path) -> str:
    table = rows(tables, "paired.csv")
    lines = [
        ("Témoin de longueur", "length"),
        ("S1D1 tiny", "s1d1-tiny-int8"),
        ("S1D1 compact", "s1d1-compact-int8"),
        ("S1D1 small", "s1d1-small-int8"),
        ("LLM 4B (Gemma 4 E4B)", "llm4b-gemma4-e4b-off"),
    ]
    threshold = float(one(table, reference="s1d1-full-int8", candidate="length")["threshold"])
    top, gap = 58, 44
    bottom = top + gap * len(lines)
    scale, body = x_axis(190, 560, -0.10, 0.40, 0.10, top - 14, bottom - 14, 2)
    zero, limit = n(scale(0)), n(scale(threshold))
    body.append(f'<line x1="{zero}" y1="{top - 14}" x2="{zero}" y2="{bottom - 14}" stroke="{AXIS}" stroke-width="1.5"/>')
    body.append(f'<line x1="{limit}" y1="{top - 22}" x2="{limit}" y2="{bottom - 14}" stroke="{ORANGE}" stroke-width="1.5" stroke-dasharray="5 4"/>')
    body.append(f'<text x="{n(scale(threshold) + 6)}" y="{top - 26}" fill="{ORANGE}">seuil 2 σ = {fr(threshold)}</text>')
    for i, (label, key) in enumerate(lines):
        r = one(table, reference="s1d1-full-int8", candidate=key)
        value, lo, hi = float(r["difference"]), float(r["lo"]), float(r["hi"])
        passes = r["rule_2sigma"] == "passe"
        color = BLUE if passes else GREY
        y = top + gap * i
        body.append(f'<text x="178" y="{y + 4}" text-anchor="end" fill="{INK}">{label}</text>')
        body.append(whisker(scale, y, value, lo, hi, color))
        verdict = "passe" if passes else "ne passe pas"
        body.append(f'<text x="572" y="{y + 4}" fill="{color}">{verdict}</text>')
    body.append(f'<text x="375" y="{bottom + 30}" text-anchor="middle" fill="{MUTED}">Écart de QWK : S1D1 full moins le candidat</text>')
    return svg(bottom + 44, body)


def results(tables: Path) -> str:
    agreement = rows(tables, "agreement_all.csv")
    floor = float(one(rows(tables, "floor.csv"), name="length")["qwk"])
    top_mark = float(one(rows(tables, "ceiling.csv"), judge="mean")["qwk"])
    bars = [
        ("S1D1 full", "s1d1-full-int8", BLUE),
        ("LLM 4B", "llm4b-gemma4-e4b-off", GREY),
        ("S1D1 small", "s1d1-small-int8", BLUE),
        ("Laya english", "laya-english-tier", GREY),
    ]
    left, right, top, bottom = 70, 540, 30, 270
    scale = lambda v: bottom - v * (bottom - top)
    body = []
    for tick in (0, 0.2, 0.4, 0.6, 0.8, 1.0):
        y = n(scale(tick))
        stroke = AXIS if tick == 0 else GRID
        body.append(f'<line x1="{left}" y1="{y}" x2="{right}" y2="{y}" stroke="{stroke}"/>')
        body.append(f'<text x="{left - 10}" y="{float(y) + 4}" text-anchor="end" fill="{MUTED}">{fr(tick, 1)}</text>')
    slot = (right - left) / len(bars)
    for i, (label, key, color) in enumerate(bars):
        value, lo, hi = interval(one(agreement, name=key))
        cx = left + slot * (i + 0.5)
        x, y = n(cx - 34), n(scale(value))
        body.append(f'<rect x="{x}" y="{y}" width="68" height="{n(bottom - scale(value))}" rx="3" fill="{color}" fill-opacity="0.85"/>')
        c, a, b = n(cx), n(scale(lo)), n(scale(hi))
        body.append(
            f'<g stroke="{INK}" stroke-width="1.5" stroke-linecap="round"><line x1="{c}" y1="{a}" x2="{c}" y2="{b}"/>'
            f'<line x1="{n(cx - 6)}" y1="{a}" x2="{n(cx + 6)}" y2="{a}"/><line x1="{n(cx - 6)}" y1="{b}" x2="{n(cx + 6)}" y2="{b}"/></g>'
        )
        body.append(f'<text x="{c}" y="{bottom - 12}" text-anchor="middle" fill="#ffffff" font-weight="600">{fr(value)}</text>')
        body.append(f'<text x="{c}" y="{bottom + 20}" text-anchor="middle" fill="{INK}">{label}</text>')
    for label, value in (("Plafond", top_mark), ("Plancher", floor)):
        y = n(scale(value))
        body.append(f'<line x1="{left}" y1="{y}" x2="{right}" y2="{y}" stroke="{ORANGE}" stroke-width="1.5" stroke-dasharray="6 4"/>')
        body.append(f'<text x="{right + 8}" y="{float(y) + 4}" fill="{ORANGE}">{label} {fr(value)}</text>')
    body.append(f'<text x="22" y="{(top + bottom) // 2}" fill="{MUTED}" text-anchor="middle" transform="rotate(-90 22 {(top + bottom) // 2})">QWK</text>')
    return svg(bottom + 36, body)


def by_tier(tables: Path) -> str:
    table = rows(tables, "by_tier.csv")
    tiers = ["trivial", "low", "medium", "high", "expert"]
    top, gap = 40, 40
    bottom = top + gap * len(tiers)
    scale, body = x_axis(170, 560, -1.0, 1.0, 0.5, top - 14, bottom - 14, 1)
    zero = scale(0)
    body.append(f'<line x1="{n(zero)}" y1="{top - 14}" x2="{n(zero)}" y2="{bottom - 14}" stroke="{AXIS}" stroke-width="1.5"/>')
    for i, tier in enumerate(tiers):
        r = one(table, name="s1d1-full-int8", tier=tier)
        error, count = float(r["mean_signed_error"]), int(r["n_ids"])
        y = top + gap * i
        x, width = min(zero, scale(error)), abs(scale(error) - zero)
        color = ORANGE if error > 0 else BLUE
        body.append(f'<text x="158" y="{y + 4}" text-anchor="end" fill="{INK}">{tier} <tspan fill="{MUTED}">({count} prompts)</tspan></text>')
        body.append(f'<rect x="{n(x)}" y="{y - 11}" width="{n(width)}" height="22" rx="3" fill="{color}" fill-opacity="0.85"/>')
        anchor, tx, ink = ("start", scale(error) + 6, INK) if error > 0 else ("end", scale(error) - 6, INK)
        if scale(error) - 6 < 230:  # no room left of the bar: write the value inside it
            anchor, tx, ink = "start", scale(error) + 8, "#ffffff"
        sign = "+" if error > 0 else ""
        body.append(f'<text x="{n(tx)}" y="{y + 4}" text-anchor="{anchor}" fill="{ink}">{sign}{fr(error, 2)}</text>')
    body.append(f'<text x="{n(scale(-0.5))}" y="{top - 22}" text-anchor="middle" fill="{BLUE}">S1D1 sous-estime</text>')
    body.append(f'<text x="{n(scale(0.5))}" y="{top - 22}" text-anchor="middle" fill="{ORANGE}">S1D1 surestime</text>')
    body.append(f'<text x="365" y="{bottom + 30}" text-anchor="middle" fill="{MUTED}">Erreur signée moyenne, en paliers, selon le palier de la référence</text>')
    return svg(bottom + 44, body)


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    tables, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    figures = {"plafond-juges.svg": ceiling, "ecarts-apparies.svg": paired, "resultats.svg": results, "erreurs-par-palier.svg": by_tier}
    for name, draw in figures.items():
        (out / name).write_text(draw(tables), encoding="utf-8")
        print(out / name)


if __name__ == "__main__":
    main()
