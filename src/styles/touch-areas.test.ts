import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDist, type DistBrowser } from '../test-support/dist-browser';

/** Compact controls answer to a 44px touch through a pseudo-element. It must not take over one that draws an icon. */
describe('touch areas', () => {
  let site: DistBrowser;

  beforeAll(async () => {
    site = await openDist();
  }, 60_000);
  afterAll(async () => {
    await site?.close();
  });

  it('leave the buttons of the American translator as drawn and make them easy to hit', async () => {
    const page = await site.browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(site.url('/american-morse-code-translator/'), { waitUntil: 'networkidle' });
    for (const target of ['text', 'morse']) {
      const found = await page.locator(`.am-in-copy[data-copy="${target}"]`).evaluate((button) => {
        const box = button.getBoundingClientRect();
        const middle = box.left + box.width / 2;
        return {
          icon: getComputedStyle(button, '::before').width,
          drawn: box.height,
          above: document.elementFromPoint(middle, box.top - 3) === button,
          below: document.elementFromPoint(middle, box.bottom + 3) === button,
        };
      });
      expect(found).toEqual({ icon: '11px', drawn: 36, above: true, below: true });
    }
    // Swap sits on the line between the two panels, and the player follows without a gap.
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const [text, morse, swap, player] = [
      await box('.am-col--text'),
      await box('.am-col--morse'),
      await box('.am-swap'),
      await box('.am-playbar'),
    ];
    expect(Math.abs(swap.y + swap.height / 2 - morse.y)).toBeLessThan(3);
    expect(Math.abs(swap.x + swap.width / 2 - (text.x + text.width / 2))).toBeLessThan(3);
    expect(Math.abs(player.y - (morse.y + morse.height))).toBeLessThan(3);
    await page.close();
  });
});
