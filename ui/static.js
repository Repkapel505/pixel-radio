// Помехи при смене трека: сколько ещё шумит эфир и само шипение.
const LENGTH = 1.2; // секунды
const SIGNAL = 9; // сколько держится чужая волна
const VOWELS = [[700, 1150], [400, 2000], [300, 800], [500, 900], [320, 2300]]; // резонансы гласных: а, э, у, о, и

// getLoudness(): настройку могут поменять на ходу
export function createStatic(getLoudness) {
  let until = 0;
  let loudness = 0;
  let context;
  let strange = false;
  let quietAt = 0;

  function hiss() {
    context ??= new AudioContext();
    context.resume();
    const buffer = new AudioBuffer({ length: context.sampleRate * LENGTH, sampleRate: context.sampleRate });
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const now = context.currentTime;
    const source = new AudioBufferSourceNode(context, { buffer });
    const tuner = new BiquadFilterNode(context, { type: 'bandpass', Q: 0.8 });
    const gain = new GainNode(context, { gain: 0 });
    // Частота скачет, будто кто-то крутит ручку настройки
    for (let t = 0; t < LENGTH; t += 0.12) tuner.frequency.setValueAtTime(700 + Math.random() * 3500, now + t);
    gain.gain.linearRampToValueAtTime(loudness, now + 0.05);
    gain.gain.setValueAtTime(loudness, now + LENGTH * 0.6);
    gain.gain.linearRampToValueAtTime(0, now + LENGTH);
    source.connect(tuner).connect(gain).connect(context.destination);
    source.onended = () => { if (performance.now() >= until) context.suspend(); };
    source.start();
  }

  // Удар по корпусу: короткий треск. strength 1: звон разбитого стекла
  function knock(strength) {
    const volume = getLoudness();
    if (volume <= 0) return;
    context ??= new AudioContext();
    context.resume();
    const length = 0.06 + strength * 0.6;
    const buffer = new AudioBuffer({ length: Math.ceil(context.sampleRate * length), sampleRate: context.sampleRate });
    const data = buffer.getChannelData(0);
    // Осколки: редкие щелчки поверх затухающего шума
    for (let i = 0; i < data.length; i++) {
      const left = 1 - i / data.length;
      data[i] = (Math.random() * 2 - 1) * (left ** 6 + (Math.random() < 0.02 ? left : 0) * strength);
    }
    const source = new AudioBufferSourceNode(context, { buffer });
    const tone = new BiquadFilterNode(context, { type: 'bandpass', Q: 0.6, frequency: 900 + strength * 3200 });
    source.connect(tone).connect(new GainNode(context, { gain: Math.min(0.4, volume * (4 + strength * 4)) })).connect(context.destination);
    // Удары частят: засыпаем, только когда всё отзвучало
    quietAt = Math.max(quietAt, performance.now() + length * 1000);
    source.onended = () => { if (performance.now() >= Math.max(until, quietAt - 20)) context.suspend(); };
    source.start();
  }

  // Голос из помех: гудение через резонансы гласных. Слов нет, но кажется, что кто-то говорит
  function voice() {
    context ??= new AudioContext();
    context.resume();
    const now = context.currentTime;
    const throat = new OscillatorNode(context, { type: 'sawtooth', frequency: 82 });
    const speech = new GainNode(context, { gain: 0 });
    const formants = [0, 1].map(() => new BiquadFilterNode(context, { type: 'bandpass', Q: 9 }));
    for (const filter of formants) throat.connect(filter).connect(speech);
    for (let t = 1.2; t < SIGNAL - 1; t += 0.13 + Math.random() * 0.12) {
      const vowel = VOWELS[Math.floor(Math.random() * VOWELS.length)];
      formants.forEach((filter, i) => filter.frequency.setTargetAtTime(vowel[i], now + t, 0.03));
      throat.frequency.setTargetAtTime(70 + Math.random() * 28, now + t, 0.05);
      speech.gain.setTargetAtTime(Math.random() < 0.22 ? 0 : loudness * 5, now + t, 0.025);
    }
    speech.gain.setTargetAtTime(0, now + SIGNAL - 1, 0.1);
    speech.connect(context.destination);
    throat.start();
    throat.stop(now + SIGNAL);
    throat.onended = () => { if (performance.now() >= until) context.suspend(); };
  }

  return {
    knock,
    // Чужая волна. Возвращает, сколько миллисекунд она продлится
    signal() {
      loudness = getLoudness();
      strange = true;
      until = performance.now() + SIGNAL * 1000;
      if (loudness > 0) { hiss(); voice(); }
      return SIGNAL * 1000;
    },
    strange: () => strange && performance.now() < until,
    // Пока true, вместо букв каша
    garbled: () => until - performance.now() > (strange ? (SIGNAL - LENGTH) * 1000 : 0),
    start() {
      loudness = getLoudness();
      strange = false;
      until = performance.now() + LENGTH * 1000;
      if (loudness > 0) hiss();
    },
    // 1 в начале помех, 0 когда волна поймана
    amount() {
      const left = until - performance.now();
      if (left <= 0) return 0;
      return strange ? 0.3 : Math.min(1, left / (LENGTH * 600));
    },
  };
}
