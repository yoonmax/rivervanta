import { describe, expect, it } from 'vitest';
import { cardToInt, parseCards } from '@rivervanta/shared';
import {
  CATEGORY,
  describeHandValue,
  evaluateHand,
  evaluateInts,
  evaluateOmaha,
  handCategory,
} from '../src';

const v = (s: string): number => evaluateInts(parseCards(s).map(cardToInt));

describe('hand evaluator categories', () => {
  const cases: [string, number][] = [
    ['As Ks Qs Js Ts 2d 3c', CATEGORY.STRAIGHT_FLUSH],
    ['5h 4h 3h 2h Ah Kd Kc', CATEGORY.STRAIGHT_FLUSH],
    ['9c 9d 9h 9s 2c 3d 4h', CATEGORY.FOUR_OF_A_KIND],
    ['Kc Kd Kh 7s 7c 2d 3h', CATEGORY.FULL_HOUSE],
    ['Kc Kd Kh 7s 7c 7d 3h', CATEGORY.FULL_HOUSE],
    ['2s 7s 9s Js Ks Ad Ac', CATEGORY.FLUSH],
    ['Ad 2c 3h 4s 5d 9c Kh', CATEGORY.STRAIGHT],
    ['Td Jc Qh Ks Ad 2c 3h', CATEGORY.STRAIGHT],
    ['7c 7d 7h As Kc 2d 3h', CATEGORY.THREE_OF_A_KIND],
    ['7c 7d 5h 5s Kc Kd 3h', CATEGORY.TWO_PAIR],
    ['7c 7d 5h 9s Kc Jd 3h', CATEGORY.ONE_PAIR],
    ['2c 7d 5h 9s Kc Jd 3h', CATEGORY.HIGH_CARD],
  ];
  it.each(cases)('%s → category %i', (hand, cat) => {
    expect(handCategory(v(hand))).toBe(cat);
  });
});

describe('hand evaluator ordering', () => {
  it('ranks the wheel below a six-high straight', () => {
    expect(v('Ad 2c 3h 4s 5d')).toBeLessThan(v('2c 3h 4s 5d 6c'));
  });
  it('uses the best kicker with two pair and a third pair on board', () => {
    // Three pairs: best two pair is KK/77, kicker must be the 5 (from the third pair), not the 3.
    expect(v('Kc Kd 7h 7s 5c 5d 3h')).toBe(v('Kc Kd 7h 7s 5c 2d 3h') + 0);
    expect(v('Kc Kd 7h 7s 5c 5d 3h')).toBeGreaterThan(v('Kc Kd 7h 7s 4c 4d 3h'));
  });
  it('compares flush kickers to the fifth card', () => {
    expect(v('As Ks 9s 7s 4s')).toBeGreaterThan(v('As Ks 9s 7s 3s'));
  });
  it('treats identical best hands as ties regardless of unused cards', () => {
    expect(v('As Ad Kc Kd Qh 2c 3d')).toBe(v('As Ad Kc Kd Qh 4c 5d'));
  });
  it('plays the board when hole cards do not help', () => {
    expect(v('2c 3d Ts Js Qs Ks As')).toBe(v('4h 5h Ts Js Qs Ks As'));
  });
  it('orders all categories strictly', () => {
    const ladder = [
      '2c 7d 5h 9s Kc',
      '7c 7d 5h 9s Kc',
      '7c 7d 5h 5s Kc',
      '7c 7d 7h As Kc',
      'Ad 2c 3h 4s 5d',
      '2s 7s 9s Js Ks',
      'Kc Kd Kh 7s 7c',
      '9c 9d 9h 9s 2c',
      '5h 4h 3h 2h Ah',
    ].map(v);
    for (let i = 1; i < ladder.length; i++) expect(ladder[i]!).toBeGreaterThan(ladder[i - 1]!);
  });
});

describe('evaluateHand', () => {
  it('returns best five cards and a readable label', () => {
    const res = evaluateHand(parseCards('Kc Kd Kh 7s 7c 7d 3h'));
    expect(res.label).toBe('Full House, Kings full of Sevens');
    expect(res.bestFive).toHaveLength(5);
    expect(describeHandValue(v('As Ks Qs Js Ts'))).toBe('Royal Flush');
  });
  it('rejects duplicates and invalid sizes', () => {
    expect(() => evaluateHand(parseCards('As Kd Qc Jh'))).toThrow(RangeError);
    expect(() => evaluateHand([...parseCards('As Kd Qc Jh 9h'), parseCards('As')[0]!])).toThrow(
      /Duplicate/,
    );
  });
});

describe('Omaha evaluation (exactly two hole + three board)', () => {
  it('does not allow a one-card flush', () => {
    // Four spades on board, one spade in hand: not a flush in Omaha.
    const res = evaluateOmaha(parseCards('As Kd 7c 2h'), parseCards('Qs Js 9s 3s 4d'));
    expect(res.category).not.toBe('Flush');
  });
  it('does not allow playing four board cards', () => {
    // Board has quads; Omaha player must use two hole cards → only full house at best with a pocket pair.
    const res = evaluateOmaha(parseCards('Kc Kd 2c 3d'), parseCards('9c 9d 9h 9s 4c'));
    expect(res.category).toBe('Full House');
  });
  it('finds a two-card straight', () => {
    const res = evaluateOmaha(parseCards('8c 7d Ac Ad'), parseCards('9s Th 6c 2d 2s'));
    expect(res.category).toBe('Straight');
  });
});
