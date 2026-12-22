// Кладёт ярлык на рабочий стол: npm run shortcut
const { app, shell } = require('electron');
const path = require('node:path');

const root = path.join(__dirname, '..');
app.whenReady().then(() => {
  const link = path.join(app.getPath('desktop'), 'Pixel Radio.lnk');
  const ok = shell.writeShortcutLink(link, 'create', {
    target: process.execPath,
    args: `"${root}"`,
    cwd: root,
    description: 'Pixel Radio',
    icon: path.join(root, 'assets', 'icon.ico'),
    iconIndex: 0,
  });
  console.log(ok ? `Ярлык готов: ${link}` : 'Ярлык не создался');
  app.exit(ok ? 0 : 1);
});
