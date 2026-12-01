import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { containRect } from './DetectionOverlay';
import { RangeGrid } from './RangeGrid';
import { PlayingCard } from './PlayingCard';
import { CardPicker } from './CardPicker';

describe('overlay geometry', () => {
  it('maps media into an object-fit: contain box', () => {
    expect(containRect(1000, 1000, 1600, 900)).toEqual({ x: 0, y: 218.75, w: 1000, h: 562.5 });
    expect(containRect(400, 1000, 400, 400)).toEqual({ x: 0, y: 300, w: 400, h: 400 });
  });
});

describe('RangeGrid', () => {
  it('renders 169 cells and marks the selected classes', () => {
    render(<RangeGrid range="AA, AKs" />);
    const cells = screen.getAllByRole('gridcell');
    expect(cells).toHaveLength(169);
    expect(
      cells
        .filter((c) => c.getAttribute('aria-pressed') === 'true')
        .map((c) => c.getAttribute('title')),
    ).toEqual(['AA', 'AKs']);
  });
  it('reports toggles', () => {
    const onToggle = vi.fn();
    render(<RangeGrid range="" onToggle={onToggle} />);
    fireEvent.click(screen.getByTitle('KQo'));
    expect(onToggle).toHaveBeenCalledWith('KQo');
  });
});

describe('PlayingCard', () => {
  it('labels known, unknown and face-down cards accessibly', () => {
    render(
      <>
        <PlayingCard card={{ rank: 'T', suit: 'h' }} />
        <PlayingCard card={null} />
        <PlayingCard card={null} faceDown />
      </>,
    );
    expect(screen.getByRole('img', { name: '10♥' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Unknown card' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Face-down card' })).toBeInTheDocument();
  });
});

describe('CardPicker', () => {
  it('disables cards already in use to prevent duplicates', () => {
    const onPick = vi.fn();
    render(<CardPicker open onOpenChange={() => {}} used={new Set([51])} onPick={onPick} />);
    expect(screen.getByRole('button', { name: 'Ac' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ks' }));
    expect(onPick).toHaveBeenCalledWith({ rank: 'K', suit: 's' });
  });
});
