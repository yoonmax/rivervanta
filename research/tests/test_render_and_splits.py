import numpy as np

from rivervanta_research.cards import CLASSES, class_index
from rivervanta_research.render import hex_rgb, render_card, spec
from rivervanta_research.synth import CROP_H, CROP_W, generate, split_of


def test_class_order_matches_typescript_contract():
    assert len(CLASSES) == 52
    assert CLASSES[0] == "2s" and CLASSES[-1] == "Ac"
    assert all(class_index(c) == i for i, c in enumerate(CLASSES))


def test_every_card_renders_with_its_suit_ink():
    for code in CLASSES:
        rgb, alpha = render_card(code, 0.5)
        assert rgb.shape == (70, 50, 3)
        assert alpha.min() < 0.5 < alpha.max()  # rounded corners are transparent
        ink = np.array(hex_rgb(spec()["ink"][code[1]]))
        dist = np.abs(rgb.reshape(-1, 3).astype(int) - ink).sum(1)
        assert (dist < 40).mean() > 0.03, code


def test_splits_are_deterministic_and_group_level():
    assert split_of("As-1-3") == split_of("As-1-3")
    samples = generate(groups_per_class=2, variants=3, seed=5)
    by_group = {}
    for s in samples:
        by_group.setdefault(s.group, set()).add(s.split)
        assert s.image.shape == (CROP_H, CROP_W, 3)
    assert all(len(v) == 1 for v in by_group.values())


def test_generation_is_reproducible():
    a = generate(1, 2, seed=9)
    b = generate(1, 2, seed=9)
    assert all(np.array_equal(x.image, y.image) for x, y in zip(a, b, strict=True))
