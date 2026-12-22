// Подменяет звук колонок придуманным битом, чтобы гифка не зависела от чужой музыки (подключает tools/gif.js)
const { contextBridge } = require('electron');

contextBridge.executeInMainWorld({
  func: () => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const context = new AudioContext();
      const out = context.createMediaStreamDestination(); // в колонки ничего не идёт
      const tone = (type, from, to, volume, start, length) => {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(from, start);
        osc.frequency.exponentialRampToValueAtTime(to, start + length);
        gain.gain.setValueAtTime(volume, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + length);
        osc.connect(gain).connect(out);
        osc.start(start);
        osc.stop(start + length);
      };
      const beat = 60 / 116;
      const tune = [330, 392, 494, 392, 440, 330, 294, 392];
      for (let i = 0; i < 120; i++) {
        const at = context.currentTime + 0.1 + i * beat;
        tone('sine', 130, 45, 0.9, at, 0.22);
        tone('square', 6000, 5000, 0.12, at + beat / 2, 0.05);
        tone('triangle', tune[i % 8], tune[i % 8], 0.25, at, beat * 0.9);
      }
      return out.stream;
    };
  },
});
