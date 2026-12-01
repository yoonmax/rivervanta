"""Repository-relative paths used by the research tooling."""

from pathlib import Path

RESEARCH = Path(__file__).resolve().parents[1]
REPO = RESEARCH.parent
CARD_SPEC = REPO / "packages" / "vision" / "src" / "spec" / "card-spec.json"
GENERATED = RESEARCH / "datasets" / "generated"
RUNS = RESEARCH / "runs"
WEB_MODELS = REPO / "apps" / "web" / "public" / "models"
REFERENCE_MEDIA = REPO / "reference-media"
