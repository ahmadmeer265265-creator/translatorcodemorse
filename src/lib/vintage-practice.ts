/** Short reference sounds load on demand and never overwrite the current translation. */
let context: AudioContext | undefined;
let tone: OscillatorNode | undefined;
function stop() {
  tone?.stop();
  tone = undefined;
}
export function hear(code: string, button: HTMLElement) {
  stop();
  const value = (key: string) => Number((document.getElementById('translator-' + key) as HTMLInputElement).value);
  const ctx = context ??= new AudioContext();
  void ctx.resume();
  const osc = tone = ctx.createOscillator();
  const gain = ctx.createGain();
  const unit = 1.2 / value('wpm');
  const volume = value('volume') / 150;
  osc.frequency.value = value('tone');
  osc.connect(gain).connect(ctx.destination);
  let t = ctx.currentTime + .02;
  gain.gain.value = 0;
  for (const char of code) {
    if (char === ' ') { t += unit * 2; continue; }
    if (char === '/') { t += unit * 2; continue; }
    gain.gain.setValueAtTime(0,t);
    gain.gain.linearRampToValueAtTime(volume,t+.005);
    t += (char === '-' ? 3 : 1) * unit;
    gain.gain.setValueAtTime(volume,t-.005);
    gain.gain.linearRampToValueAtTime(0,t);
    t += unit;
  }
  button.setAttribute('aria-pressed','true');
  osc.onended = () => {
    if (tone === osc) tone = undefined;
    button.removeAttribute('aria-pressed');
    gain.disconnect();
  };
  osc.start();
  osc.stop(t);
}
export function setup(dialog: HTMLDialogElement) {
  const lookup = new Map(Array.from(document.querySelectorAll<HTMLElement>('[data-signal]'), b => [b.firstChild!.textContent, b.dataset.signal]));
  const samples = ['SOS','HELLO','GOOD LUCK','RADIO','THANK YOU','MORSE','73','I LOVE YOU'];
  const answer = dialog.querySelector('input')!;
  const feedback = dialog.querySelector<HTMLElement>('#vt-hint')!;
  let n = 0;
  const clear = () => { stop(); answer.value = ''; feedback.textContent = ''; };
  clear();
  dialog.onclose = stop;
  dialog.querySelector<HTMLButtonElement>('[data-next]')!.onclick = () => { clear(); n = (n+1) % samples.length; answer.focus(); };
  dialog.querySelector<HTMLButtonElement>('[data-reveal]')!.onclick = () => feedback.textContent = samples[n];
  dialog.querySelector('form')!.onsubmit = event => {
    event.preventDefault();
    feedback.textContent = answer.value.trim().toUpperCase() === samples[n] ? 'Correct!' : 'Try again or choose Reveal.';
  };
  const play = dialog.querySelector<HTMLButtonElement>('[data-hear]')!;
  play.onclick = () => hear([...samples[n]!].map(c => lookup.get(c) ?? '/').join(' '),play);
}
