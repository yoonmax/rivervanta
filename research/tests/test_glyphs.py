import numpy as np
import pytest

from rivervanta_research.glyphs import CLASSES, OTHER, SIZE, fonts, preprocess, sample


@pytest.mark.skipif(not fonts()[0], reason="fonts not fetched (scripts/fetch_fonts.py)")
def test_every_class_produces_normalised_crops():
    rng = np.random.default_rng(0)
    for cls in range(len(CLASSES)):
        x = None
        for _ in range(10):
            x = sample(cls, rng)
            if x is not None:
                break
        assert x is not None, CLASSES[cls]
        assert x.shape == (SIZE, SIZE) and x.dtype == np.float32
        assert 0.0 <= x.min() and x.max() <= 1.0


def test_class_contract_matches_typescript():
    assert CLASSES[:13] == list("23456789TJQKA")
    assert CLASSES[13:17] == ["pip_s", "pip_h", "pip_d", "pip_c"]
    assert OTHER == 17


def test_preprocess_matches_documented_transform():
    img = np.zeros((40, 40, 3), np.uint8)
    img[10:30, 15:25] = 255  # white bar on black
    out = preprocess(img, (15, 10, 25, 30))
    assert out.shape == (SIZE, SIZE)
    assert out[SIZE // 2, SIZE // 2] == pytest.approx(1.0)
    assert out[0, 0] == pytest.approx(0.0)
