// Слушает то, что идёт в колонки (loopback). Звук никуда не пишется и не отправляется: считаем только громкость полос.
const RETRY_MS = 3000;
const FILTERS = {
  bass: { type: 'lowpass', frequency: 150 }, // бочка и бас
  mid: { type: 'bandpass', frequency: 900, Q: 0.5 }, // голос, гитары, синты
  high: { type: 'highpass', frequency: 5000 }, // тарелки и хэты
};

export function createListener() {
  let analysers = null;
  const samples = new Float32Array(2048);

  async function connect() {
    let context;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true, // без видео браузер звук не отдаёт, поэтому берём картинку своего же окна и сразу гасим
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      for (const track of stream.getVideoTracks()) track.stop();
      const [track] = stream.getAudioTracks();
      if (!track) throw new Error('нет звуковой дорожки');
      // macOS без разрешения отдаёт уже законченную дорожку и молчит об этом
      if (track.readyState === 'ended') throw new Error('система не дала доступ к звуку');

      context = new AudioContext();
      const source = context.createMediaStreamSource(new MediaStream([track]));
      const nodes = Object.entries(FILTERS).map(([band, options]) => {
        const analyser = new AnalyserNode(context, { fftSize: samples.length });
        source.connect(new BiquadFilterNode(context, options)).connect(analyser);
        return [band, analyser];
      });
      await context.resume();
      analysers = nodes;
      // Сменились наушники или колонки: подключаемся заново
      track.onended = () => { analysers = null; context.close(); setTimeout(connect, RETRY_MS); };
    } catch (error) {
      console.warn('Радио не слышит звук:', error.message);
      context?.close();
      setTimeout(connect, RETRY_MS * 5);
    }
  }
  connect();

  // Средняя громкость каждой полосы за последние 40 мс или null, если звук недоступен
  return () => analysers && Object.fromEntries(analysers.map(([band, analyser]) => {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const value of samples) sum += value * value;
    return [band, Math.sqrt(sum / samples.length)];
  }));
}
