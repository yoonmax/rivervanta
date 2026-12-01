"""Card vocabulary shared with the TypeScript packages (class order is part of the model contract)."""

RANKS = "23456789TJQKA"
SUITS = "shdc"
CLASSES = [r + s for r in RANKS for s in SUITS]  # index = rank_index * 4 + suit_index


def class_index(code: str) -> int:
    return RANKS.index(code[0]) * 4 + SUITS.index(code[1])
