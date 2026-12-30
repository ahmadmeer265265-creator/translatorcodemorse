import { describe, expect, it } from 'vitest';
import { keepMorseTogether } from '../../scripts/keep-morse-together';

const page = (body: string) => `<head><title>-.-.</title></head><main id="main">${body}</main>`;
const kept = (body: string) =>
  keepMorseTogether(page(body)).replace(/<span class="morse-letter">([.-]+)<\/span>/g, '[$1]').match(/<main[^>]*>([\s\S]*)<\/main>/)![1];

describe('keepMorseTogether', () => {
  it('wraps each letter that contains a dash and leaves the spaces free to break', () => {
    expect(kept('<code>.... . .-.. / -.-.</code>')).toBe('<code>.... . [.-..] / [-.-.]</code>');
  });

  it('leaves words, ranges and single dashes alone', () => {
    const text = '<p>one-letter form, 2-3 units, A - B, e-mail. Wait...</p>';
    expect(kept(text)).toBe(text);
  });

  it('does not touch attributes, scripts, fields or text outside main', () => {
    const body = '<img alt="-.-."><script>const a="-.-."</script><textarea>-.-.</textarea>';
    expect(kept(body)).toBe(body);
    expect(keepMorseTogether(page(body))).toContain('<title>-.-.</title>');
  });

  it('never changes the visible text', () => {
    const body = '<p>Send <code>-.-- . ...</code> for yes, <b>-. ---</b> for no.</p>';
    expect(keepMorseTogether(page(body)).replace(/<[^>]+>/g, '')).toBe(page(body).replace(/<[^>]+>/g, ''));
  });
});
