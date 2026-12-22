// Что играет в открытых Spotify и Music. Выполняет osascript на маке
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
      });
    } catch (error) {} // плеер не установлен или ему запретили отвечать
  }
  return JSON.stringify(list);
}
