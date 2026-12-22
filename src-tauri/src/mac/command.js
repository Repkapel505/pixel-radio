// Команда плееру: osascript ... <команда> <плеер>
function run([command, id]) {
  const found = [['Spotify', 'com.spotify.client'], ['Music', 'com.apple.Music']].find(([name]) => name === id);
  if (!found) return;
  const player = Application(found[1]);
  if (!player.running()) return;
  if (command.startsWith('volume:')) player.soundVolume = Math.round(Number(command.slice(7)) * 100);
  else if (command === 'toggle') player.playpause();
  else if (command === 'pause') player.pause();
  else if (command === 'next') player.nextTrack();
  else if (command === 'prev') player.previousTrack();
}
