"""Re-verifies the committed evaluator vectors against PokerKit."""

import json

import pytest
from pokerkit import StandardHighHand

from rivervanta_research.paths import REPO

FIXTURE = REPO / "packages" / "poker" / "test" / "fixtures" / "pokerkit-vectors.json"


@pytest.mark.skipif(not FIXTURE.exists(), reason="vectors not generated")
def test_committed_vectors_match_pokerkit():
    data = json.loads(FIXTURE.read_text())
    for h in data["hands"][:500]:
        hand = StandardHighHand.from_game("".join(h["cards"][:2]), "".join(h["cards"][2:]))
        assert hand.entry.index == h["strength"]
