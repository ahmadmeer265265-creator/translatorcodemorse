/**
 * A demo phrase lets Play work before the visitor types. It is not their text,
 * so it has to give way without ever touching anything they wrote:
 * - a click, paste or drop in a field clears the phrase first
 * - keyboard or scripted focus selects it, so the first key replaces it
 * Scrolling the page with a finger on the field is not a click and keeps it.
 */
export function manageSample(options: {
  phrase: string;
  /** The field that holds the phrase. */
  source: HTMLTextAreaElement;
  /** Every field the visitor can edit. */
  fields: HTMLTextAreaElement[];
  /** Empties the tool the same way the visitor would. */
  clear: (field: HTMLTextAreaElement) => void;
}) {
  const { phrase, source, fields, clear } = options;
  let active = true;
  let pointer = false;
  const showing = () => active && source.value === phrase;
  for (const field of fields) {
    const drop = () => {
      pointer = false;
      if (!showing()) return;
      active = false;
      clear(field);
    };
    field.addEventListener('pointerdown', () => { pointer = true; });
    field.addEventListener('pointercancel', () => { pointer = false; });
    for (const name of ['click', 'paste', 'drop']) field.addEventListener(name, drop);
    field.addEventListener('focus', () => {
      if (!pointer && showing()) field.select();
    });
    field.addEventListener('input', () => { active = false; });
  }
}
