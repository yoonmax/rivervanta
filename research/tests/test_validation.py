import numpy as np

from scripts.validate_dataset import validate


def _data(n=104):
    rng = np.random.default_rng(0)
    images = rng.integers(0, 255, size=(n, 64, 48, 3), dtype=np.uint8)
    labels = np.arange(n) % 52
    groups = np.array([f"g{i}" for i in range(n)])
    splits = np.array(["train", "val", "test", "train"] * (n // 4))
    return images, labels, splits, groups


def test_clean_dataset_passes():
    assert validate(*_data()) == []


def test_group_leakage_is_detected():
    images, labels, splits, groups = _data()
    groups[1] = groups[0]  # same group in train and val
    assert any("leakage" in e for e in validate(images, labels, splits, groups))


def test_cross_split_duplicates_are_detected():
    images, labels, splits, groups = _data()
    images[1] = images[0]
    assert any("identical" in e for e in validate(images, labels, splits, groups))
