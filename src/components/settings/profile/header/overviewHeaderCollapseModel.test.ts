import { describe, expect, it } from 'vitest';
import {
  collapseProgressForScroll,
  collapsedIdentityTransform,
  isOverviewHeaderCollapsed,
  settleCollapseProgress,
} from './overviewHeaderCollapseModel';

/**
 * The overview header's collapse: when it starts and ends as the page
 * scrolls, which changes are skipped, and where the small identity sits.
 */

describe('collapseProgressForScroll', () => {
  it('stays at zero for the first 20 px and reaches one at 96 px', () => {
    expect(collapseProgressForScroll(0)).toBe(0);
    expect(collapseProgressForScroll(20)).toBe(0);
    expect(collapseProgressForScroll(58)).toBe(0.5);
    expect(collapseProgressForScroll(96)).toBe(1);
    expect(collapseProgressForScroll(400)).toBe(1);
    expect(collapseProgressForScroll(-30)).toBe(0);
  });
});

describe('settleCollapseProgress', () => {
  it('keeps the current progress for a change under half a percent', () => {
    expect(settleCollapseProgress(0.5, 0.504)).toBe(0.5);
    expect(settleCollapseProgress(0.5, 0.51)).toBe(0.51);
    expect(settleCollapseProgress(0, 1)).toBe(1);
  });
});

describe('isOverviewHeaderCollapsed', () => {
  it('counts the header as collapsed from 98%', () => {
    expect(isOverviewHeaderCollapsed(0.97)).toBe(false);
    expect(isOverviewHeaderCollapsed(0.98)).toBe(true);
    expect(isOverviewHeaderCollapsed(1)).toBe(true);
  });
});

describe('collapsedIdentityTransform', () => {
  it('moves the identity into place and to its full size', () => {
    expect(collapsedIdentityTransform(0)).toBe('translate3d(-14px, 4px, 0) scale(0.9)');
    expect(collapsedIdentityTransform(1)).toBe('translate3d(0px, 0px, 0) scale(1)');
  });
});
