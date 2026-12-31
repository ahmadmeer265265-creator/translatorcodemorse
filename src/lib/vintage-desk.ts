import { buildTimeline, timelineDuration } from './morse-audio';
import { mountWave } from './desk-wave';
import { manageSample } from './sample-text';
import * as audio from './vintage-practice';

const SAMPLE = 'Hello world';

/** Extra controls for the vintage view. Translator.astro owns both fields,
 * the mode lifecycle, clipboard, audio, share links, counters and settings. */
export function mountDesk({ empty = false }: { empty?: boolean } = {}) {
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
  const field = (name: string) => find<HTMLTextAreaElement>('#translator-' + name);
  const text = field('text');
  const morse = field('morse');
  const range = (id: string) => find<HTMLInputElement>('#translator-' + id);
  const speed = range('wpm');
  const speedLabel = find('#vt-speed');
  const privateButtons = document.querySelectorAll<HTMLButtonElement>('.vt [data-copy="translator-text"], .vt [data-both], .vt [data-share-copy], .vt [data-share-native]');
  const marks = find('#vt-marks');
  const mask = find('[data-text-mask]');
  const isHidden = () => !mask.hidden;
  const practice = find<HTMLDialogElement>('#vt-practice');
  const flash = find<HTMLButtonElement>('[data-flash-toggle]');
  const flashSetting = find<HTMLInputElement>('#vt-flash');
  const play = find<HTMLButtonElement>('#translator-play');
  const emit = (control: HTMLElement, name = 'input') => control.dispatchEvent(new Event(name, { bubbles: true }));
  const setValue = (control: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    control.value = value;
    emit(control);
  };
  let timer = 0;
  function toast(message: string) {
    const tip = find('#vt-toast');
    tip.hidden = false;
    tip.textContent = message;
    clearTimeout(timer);
    timer = window.setTimeout(() => tip.hidden = true, 1800);
  }

  // Keep the accessible, editable string intact. Only the presentation uses round marks.
  const renderWave = mountWave(find('[data-play-progress]'));
  const time = find('[data-play-time]');
  const spacing = range('farnsworth');
  let lastTiming = '';
  let previous = '';
  function refresh() {
    const hidden = isHidden();
    for (const el of privateButtons) {
      el.disabled = hidden || !text.value;
    }
    const textOutput = expand.closest('[data-panel="text"]');
    expand.disabled = textOutput ? hidden || !text.value : !morse.value;
    if (speedLabel.textContent !== speed.value + ' WPM') speedLabel.textContent = speed.value + ' WPM';
    flashSetting.checked = flash.getAttribute('aria-pressed') === 'true';
    flashSetting.disabled = flash.disabled;
    const timing = speed.value + '/' + spacing.value;
    if (previous !== morse.value || timing !== lastTiming) {
      lastTiming = timing;
      const segments = morse.value.length > 5000 ? [] : buildTimeline(morse.value.replace(/\n/g, ' / '), {
        wpm: Number(speed.value), farnsworthWpm: Number(spacing.value),
      });
      renderWave(segments);
      const seconds = Math.ceil(timelineDuration(segments) / 1000);
      time.dataset.estimate = seconds ? ' / ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0') : '';
    }
    if (previous === morse.value) return;
    previous = morse.value;
    const drawing = document.createDocumentFragment();
    // Large and non-standard strings stay in the native scrolling text field.
    if (!previous || previous.length > 110 || /[^.\/ #\-]|[.-]{8}/.test(previous)) { marks.replaceChildren(); return; }
    for (const word of previous.split(/(\/| {3,})/)) {
      const node = document.createElement('span');
      if (word === '/') {
        const gap = document.createElement('em');
        gap.textContent = '/';
        node.append(gap);
      } else if (word.startsWith('   ')) {
        node.style.width = '1.5rem';
      } else {
        for (const letter of word.trim().split(/ +/).filter(Boolean)) {
          const group = document.createElement('b');
          for (const sign of letter) {
            if (sign === '#') group.append('#');
            else {
              const mark = document.createElement('i');
              if (sign === '-') mark.className = 'dah';
              group.append(mark);
            }
          }
          node.append(group);
        }
      }
      drawing.append(node);
    }
    marks.replaceChildren(drawing);
  }
  const panels = find('[data-panels]');
  const expand = find<HTMLButtonElement>('[data-expand]');
  function placeControls() {
    const [input, output] = panels.querySelectorAll('[data-panel]');
    input.querySelector('.vt-row')!.append(find('[data-clear]'));
    input.querySelector('.vt-bottom')!.append(find('[data-paste]'));
    output.querySelector('.vt-row')!.append(expand);
    expand.setAttribute('aria-label', 'Expand ' + output.querySelector('label')!.textContent);
    refresh();
  }
  new MutationObserver(placeControls).observe(panels, { childList: true });
  if (panels.firstElementChild?.matches('[data-panel=morse]')) placeControls();

  // The controller updates counters for typed, tapped and mic-decoded messages.
  const changes = new MutationObserver(refresh);
  for (const key of ['text','morse']) changes.observe(find('[data-'+key+'-count]'), { childList: true });
  changes.observe(mask, { attributes: true, attributeFilter: ['hidden'] });
  changes.observe(flash, { attributes: true, attributeFilter: ['disabled','aria-pressed'] });
  changes.observe(find('#translator-farnsworth-value'), { childList: true });
  changes.observe(find('#translator-wpm-value'), { childList: true });
  flashSetting.onchange = () => flash.click();
  // Use the native field if the stylized marks would clip the message.
  function fitMarks() {
    if (marks.clientHeight && (marks.scrollHeight > marks.clientHeight + 1 || marks.scrollWidth > marks.clientWidth + 1)) marks.replaceChildren();
  }
  // A resize callback runs after layout, including after the first render.
  // Recheck edits on a later frame, without a forced synchronous initial layout.
  const edits = new MutationObserver(() => requestAnimationFrame(fitMarks));
  new ResizeObserver(() => {
    fitMarks();
    edits.observe(marks, { childList: true });
  }).observe(marks);

  function choose(attr: 'tab' | 'pref', value: string) {
    document.querySelectorAll<HTMLElement>('[data-'+attr+']').forEach(item => {
      const key = item.dataset[attr]!;
      item.setAttribute('aria-pressed', String(key === value));
      find(attr === 'tab' ? '[data-group='+key+']' : '#vt-'+key).hidden = key !== value;
    });
  }
  function reset() {
    for (const name of ['preset','sound-type','waveform']) {
      const select = find<HTMLSelectElement>('[data-'+name+']');
      select.value = name === 'preset' ? 'standard' : name === 'sound-type' ? 'cw' : 'sine';
      emit(select, 'change');
    }
    for (const id of ['tone','volume']) setValue(range(id), range(id).defaultValue);
    document.querySelectorAll<HTMLInputElement>('#vt-prefs input:checked:not([data-slash]), [data-slash]:not(:checked)').forEach(el => el.click());
  }
  const closeMenus = (except?: Element | null) => document.querySelectorAll<HTMLDetailsElement>('.vt-tools details[open]').forEach(el => {
    if (el !== except) el.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    document.querySelector<HTMLElement>('.vt-tools details[open] summary')?.focus();
    closeMenus();
  });
  let large = '';
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); toast('Copied'); }
    catch { toast('Select the text and use Copy.'); }
  };
  document.addEventListener('click', async event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button');
    closeMenus(button ? null : event.target.closest('details'));
    if (!button || !button.closest('.vt-home')) return;
    const data = button.dataset;
    const panel = button.closest('[data-panel]');
    if (data.dialog) find<HTMLDialogElement>('#'+data.dialog).showModal();
    if ('close' in data) button.closest('dialog')?.close();
    if ('reset' in data) reset();
    if (data.pref) choose('pref', data.pref);
    if (data.tab) choose('tab', data.tab);
    if (data.speed) setValue(speed, data.speed);
    if ('paste' in data && panel) {
      const input = panel.querySelector('textarea')!;
      try { setValue(input, await navigator.clipboard.readText()); }
      catch { input.select(); toast('Use Paste on your keyboard or device menu.'); }
    }
    if ('expand' in data && panel) {
      large = panel.querySelector('textarea')!.value;
      find('#vt-et').textContent = panel.querySelector('label')!.textContent;
      find('#vt-large').textContent = large;
      find<HTMLDialogElement>('#vt-expanded').showModal();
    }
    if ('copyLarge' in data) { button.closest('dialog')?.close(); await copy(large); }
    if ('both' in data && !isHidden()) await copy(text.value+'\n'+morse.value);
    if (data.example || button.id === 'vt-random') {
      find<HTMLInputElement>('[value="text-to-morse"]').click();
      if (isHidden()) find('[data-show-text]').click();
      if (data.example) setValue(text, data.example);
      else find('[data-random]').click();
    }
    if (data.signal || data.dialog === practice.id) {
      if (play.dataset.playing === 'true') play.click();
      if (data.signal) audio.hear(data.signal, button);
      else audio.setup(practice);
    }
  });
  if (!empty && !location.hash && !text.value && !morse.value) {
    setValue(text, SAMPLE);
    manageSample({
      phrase: SAMPLE,
      source: text,
      fields: [text, morse],
      clear(field) {
        text.value = '';
        morse.value = '';
        emit(field);
      },
    });
  } else {
    // On a slow connection the visitor can type before this script arrives.
    if (text.value && !morse.value) emit(text);
    else if (morse.value && !text.value) emit(morse);
    refresh();
  }
}
