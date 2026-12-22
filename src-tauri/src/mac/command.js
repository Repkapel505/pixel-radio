// Команда плееру: osascript ... <команда> <плеер>
function run([command, id]) {
  const found = [['Spotify', 'com.spotify.client'], ['Music', 'com.apple.Music']].find(([name]) => name === id);
  if (!found) return;
  const player = Application(found[1]);
  if (!player.running()) return;
  if (command.startsWith('volume:')) player.soundVolume = Math.round(Number(command.slice(7)) * 100);
  else if (command.startsWith('shuffle:')) player[id === 'Spotify' ? 'shuffling' : 'shuffleEnabled'] = command === 'shuffle:on';
  else if (command.startsWith('repeat:')) {
    const mode = command.slice(7);
    if (id === 'Spotify') player.repeating = mode !== 'off';
    else player.songRepeat = { track: 'one', list: 'all' }[mode] ?? 'off';
  } else if (command === 'toggle') player.playpause();
  else if (command === 'pause') player.pause();
  else if (command === 'next') player.nextTrack();
  else if (command === 'prev') player.previousTrack();
}
