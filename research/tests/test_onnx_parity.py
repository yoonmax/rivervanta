"""ONNX inference parity for the published model (skipped when training extras are absent)."""

import json

import numpy as np
import pytest

from rivervanta_research.paths import WEB_MODELS

ort = pytest.importorskip("onnxruntime")
torch = pytest.importorskip("torch")

MODEL = WEB_MODELS / "card-classifier-v1.onnx"


@pytest.mark.train
@pytest.mark.skipif(not MODEL.exists(), reason="model not exported")
def test_published_model_metadata_and_shapes():
    meta = json.loads((WEB_MODELS / "card-classifier-v1.json").read_text())
    assert len(meta["classes"]) == 52
    assert meta["parity"]["argmaxAgreement"] == 1.0
    sess = ort.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
    out = sess.run(None, {"input": np.zeros((3, 3, 64, 48), np.float32)})[0]
    assert out.shape == (3, 52)


@pytest.mark.train
@pytest.mark.skipif(not MODEL.exists(), reason="model not exported")
def test_published_model_classifies_rendered_cards():
    from rivervanta_research.cards import CLASSES
    from rivervanta_research.model import to_tensor
    from rivervanta_research.synth import crop_variant, make_group

    rng = np.random.default_rng(123)
    sess = ort.InferenceSession(str(MODEL), providers=["CPUExecutionProvider"])
    correct = 0
    for label in range(52):
        img, box = make_group(rng, label, f"t{label}")
        x = to_tensor(crop_variant(rng, img, box)[None]).numpy()
        correct += int(sess.run(None, {"input": x})[0].argmax() == label)
    assert correct >= 50, f"{correct}/52 ({CLASSES[0]}..)"
