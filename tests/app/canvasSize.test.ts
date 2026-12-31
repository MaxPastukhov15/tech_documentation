import { describe, it, expect } from 'vite-plus/test';
import { fitScale } from '../../src/app/viewer/canvasSize';

describe('fitScale', () => {
  it('zoom 1 fits width exactly', () => {
    expect(fitScale(420, 598, 800, 2, 1)).toBe((800 * 2) / 420);
  });
  it('zoom 4 stays within canvas limits', () => {
    const s = fitScale(420, 598, 800, 2, 4);
    expect(420 * s).toBeLessThanOrEqual(4096);
    expect(598 * s).toBeLessThanOrEqual(4096);
    expect(420 * 598 * s * s).toBeLessThanOrEqual(16e6);
  });
  it('clamps landscape pages too', () => {
    const s = fitScale(1200, 300, 800, 3, 4);
    expect(1200 * s).toBeLessThanOrEqual(4096);
    expect(1200 * 300 * s * s).toBeLessThanOrEqual(16e6);
  });
});
