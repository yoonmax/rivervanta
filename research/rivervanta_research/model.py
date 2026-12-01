"""Small convolutional card classifier (52 classes)."""

from __future__ import annotations

import torch
from torch import nn

MEAN = (0.5, 0.5, 0.5)
STD = (0.25, 0.25, 0.25)


def block(cin: int, cout: int) -> nn.Sequential:
    return nn.Sequential(
        nn.Conv2d(cin, cout, 3, padding=1, bias=False), nn.BatchNorm2d(cout), nn.ReLU(inplace=True)
    )


class CardNet(nn.Module):
    """~0.2 M parameters; input N×3×64×48 normalised RGB, output 52 logits."""

    def __init__(self, classes: int = 52) -> None:
        super().__init__()
        self.features = nn.Sequential(
            block(3, 24),
            block(24, 24),
            nn.MaxPool2d(2),  # 32×24
            block(24, 48),
            block(48, 48),
            nn.MaxPool2d(2),  # 16×12
            block(48, 96),
            nn.MaxPool2d(2),  # 8×6
            block(96, 128),
            nn.AdaptiveAvgPool2d(1),
        )
        self.head = nn.Sequential(nn.Flatten(), nn.Dropout(0.2), nn.Linear(128, classes))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.head(self.features(x))


def parameter_count(model: nn.Module) -> int:
    return sum(p.numel() for p in model.parameters())


def to_tensor(images, device="cpu") -> torch.Tensor:
    """uint8 N×H×W×3 → normalised float N×3×H×W."""
    import numpy as np

    x = torch.from_numpy(np.ascontiguousarray(images)).to(device).permute(0, 3, 1, 2).float() / 255
    mean = torch.tensor(MEAN, device=device).view(1, 3, 1, 1)
    std = torch.tensor(STD, device=device).view(1, 3, 1, 1)
    return (x - mean) / std
