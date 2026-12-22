// Скрипты для macOS (JavaScript внутри osascript). Плееры не запускаем: спрашиваем только открытые.
const PLAYERS = "[['Spotify', 'com.spotify.client'], ['Music', 'com.apple.Music']]";

const MAC_POLL = `
function run() {
  const list = [];
  for (const [id, bundle] of ${PLAYERS}) {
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
}`;

const MAC_COMMAND = `
function run([command, id]) {
  const found = ${PLAYERS}.find(([name]) => name === id);
  if (!found) return;
  const player = Application(found[1]);
  if (!player.running()) return;
  if (command.startsWith('volume:')) player.soundVolume = Math.round(Number(command.slice(7)) * 100);
  else if (command === 'toggle') player.playpause();
  else if (command === 'pause') player.pause();
  else if (command === 'next') player.nextTrack();
  else if (command === 'prev') player.previousTrack();
}`;

module.exports = { MAC_COMMAND, MAC_POLL };
