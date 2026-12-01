"""Generate evaluator cross-validation vectors with PokerKit (reference implementation).

Writes packages/poker/test/fixtures/pokerkit-vectors.json, consumed by Vitest to check that
the TypeScript evaluator orders hands exactly like PokerKit and assigns the same categories,
plus exact equities computed by brute-force enumeration with PokerKit's evaluator.

Usage: uv run python scripts/make_pokerkit_vectors.py [--hands 3000] [--with-preflop]
"""

from __future__ import annotations

import argparse
import itertools
import json
import random

from pokerkit import StandardHighHand

from rivervanta_research.paths import REPO

DECK = [r + s for r in "23456789TJQKA" for s in "shdc"]
LABELS = {
    "High card": 0,
    "One pair": 1,
    "Two pair": 2,
    "Three of a kind": 3,
    "Straight": 4,
    "Flush": 5,
    "Full house": 6,
    "Four of a kind": 7,
    "Straight flush": 8,
}


def best(hole: list[str], board: list[str]) -> StandardHighHand:
    return StandardHighHand.from_game("".join(hole), "".join(board))


def exact_equity(h1: list[str], h2: list[str], board: list[str]) -> dict:
    used = set(h1 + h2 + board)
    rest = [c for c in DECK if c not in used]
    win = tie = n = 0
    for run in itertools.combinations(rest, 5 - len(board)):
        b = board + list(run)
        a, c = best(h1, b), best(h2, b)
        n += 1
        if a > c:
            win += 1
        elif a == c:
            tie += 1
    return {
        "hero": h1,
        "villain": h2,
        "board": board,
        "outcomes": n,
        "win": win / n,
        "tie": tie / n,
        "equity": (win + tie / 2) / n,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hands", type=int, default=3000)
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument(
        "--with-preflop", action="store_true", help="also enumerate AsAh vs KdKc preflop (slow)"
    )
    args = ap.parse_args()
    rng = random.Random(args.seed)
    hands = []
    for _ in range(args.hands):
        cards = rng.sample(DECK, 7)
        h = best(cards[:2], cards[2:])
        hands.append(
            {"cards": cards, "category": LABELS[h.entry.label.value], "strength": h.entry.index}
        )
    # Pairwise ordering is implied by PokerKit's entry index (lower index = stronger hand).
    equities = [
        exact_equity(["9h", "8h"], ["As", "Ad"], ["Th", "7h", "2c"]),
        exact_equity(["Ah", "Kh"], ["Qc", "Qd"], ["Qh", "7c", "2h"]),
        exact_equity(["5c", "4c"], ["Ks", "Kd"], ["3h", "6d", "Jc", "2s"]),
    ]
    if args.with_preflop:
        equities.append(exact_equity(["As", "Ah"], ["Kd", "Kc"], []))
    out = {
        "generator": "research/scripts/make_pokerkit_vectors.py",
        "reference": "pokerkit StandardHighHand",
        "seed": args.seed,
        "hands": hands,
        "equities": equities,
    }
    target = REPO / "packages" / "poker" / "test" / "fixtures" / "pokerkit-vectors.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(out, separators=(",", ":")) + "\n")
    print(f"wrote {len(hands)} hands and {len(equities)} exact equities to {target}")


if __name__ == "__main__":
    main()
