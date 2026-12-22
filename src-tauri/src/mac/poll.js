// Что играет в открытых Spotify и Music. Выполняет osascript на маке
// Чего плеер не знает, то null: из-за одного поля не должен пропасть весь трек
function ask(question) {
  try { return question() ?? null; } catch (error) { return null; }
}
function run() {
  const list = [];
  for (const [id, bundle] of [['Spotify', 'com.spotify.client'], ['Music', 'com.apple.Music']]) {
    try {
      const player = Application(bundle);
      if (!player.running()) continue;
      const state = player.playerState();
      if (state === 'stopped') continue;
      const track = player.currentTrack;
      const spotify = id === 'Spotify';
      list.push({
        id,
        title: track.name(),
        artist: track.artist(),
        playing: state === 'playing',
        position: player.playerPosition() || 0,
        duration: (track.duration() || 0) / (spotify ? 1000 : 1),
        volume: player.soundVolume() / 100,
        cover: spotify ? track.artworkUrl() : null,
        album: ask(() => track.album()) ?? '',
        number: ask(() => track.trackNumber()),
        shuffle: ask(() => (spotify ? player.shuffling() : player.shuffleEnabled())),
        // Spotify на маке знает только «повторять или нет», без повтора одного трека
        repeat: ask(() => (spotify ? (player.repeating() ? 'list' : 'off') : { one: 'track', all: 'list' }[player.songRepeat()] ?? 'off')),
      });
    } catch (error) {} // плеер не установлен или ему запретили отвечать
  }
  return JSON.stringify(list);
}
