// Genera el programa para el sistema en el que se ejecuta.
// En Windows, en dist/, las dos formas de MultiTracker:
// - MultiTracker-Setup-<versión>.exe: instalador. La versión instalada se actualiza sola desde las releases de GitHub
//   y descarga solo lo que cambia gracias al .blockmap; latest.yml le dice cuál es la última versión.
// - MultiTracker.exe: portable, un solo archivo sin instalar nada. También va en el .zip, con las licencias a la vista.
// En Linux (desde Windows, con WSL), en dist-linux/: MultiTracker-<versión>-x86_64.AppImage, que también se actualiza
// solo, y su latest-linux.yml.
// Uso: node build/build-exe.js 1.14.5. Los archivos de dist/ y dist-linux/ van en la release de esa versión en GitHub.
// Solo incluye lo que Git publicaría: lo ignorado (userdata/, la fuente Upheaval...) nunca llega al programa.
// Con --avanzada genera la edición avanzada (splits de LiveSplit) en dist-avanzada/: otro programa, con su propio
// nombre, carpeta de ajustes e instalación, que no se publica ni se actualiza solo. La normal no lleva sus archivos.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT, WORK, ELECTRON, ELECTRON_UPDATER, installTools, installRuntime, run } = require('./tools.js');

const VERSION = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(VERSION || '')) throw new Error('Indica la versión: node build/build-exe.js 1.14.5 [--avanzada]');
const ADVANCED = process.argv.includes('--avanzada');
const REPO = { owner: 'maflatv', repo: 'Isaac-MultiTracker' };
const NAME = ADVANCED ? 'MultiTracker Avanzado' : 'MultiTracker';
const FILE_NAME = ADVANCED ? 'MultiTracker-Avanzado' : 'MultiTracker';
// Archivos que solo lleva la edición avanzada.
const ADVANCED_FILES = ['lib/splitter.js', 'lib/splits.js', 'lib/timer.js', 'app/livesplit.html', 'app/livesplit.js', 'app/livesplit.css', 'app/livesplit-i18n.js', 'app/timer-view.js', 'app/timer-view.css'];

const LINUX = process.platform === 'linux';
if (!LINUX && process.platform !== 'win32') throw new Error('Solo se compila en Windows o en Linux (WSL).');
const DIST = path.join(ROOT, (ADVANCED ? 'dist-avanzada' : 'dist') + (LINUX ? '-linux' : ''));
const STAGE = path.join(WORK, 'stage');
const OUT = path.join(WORK, 'out');
// Lo que necesita la aplicación en marcha. El resto del repositorio (README, pruebas, scripts .bat...) no va dentro.
const APP_FILES = ['app', 'data', 'lib', 'desktop', 'tracker.js', 'paths.js', 'server.js', 'build/icon.ico', 'build/icon.png', 'LICENSE'];
const SETUP = `${FILE_NAME}-Setup-${VERSION}.exe`;
const PORTABLE = `${FILE_NAME}.exe`;
const ZIP = `${FILE_NAME}-${VERSION}-windows-x64.zip`;
const APPIMAGE = `${FILE_NAME}-${VERSION}-x86_64.AppImage`;

function stage() {
  fs.rmSync(STAGE, { recursive: true, force: true });
  const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...APP_FILES], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter(rel => rel && fs.existsSync(path.join(ROOT, rel)) && (ADVANCED || !ADVANCED_FILES.includes(rel)));
  for (const rel of tracked) {
    const to = path.join(STAGE, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), to);
    // Un solo error de sintaxis deja una ventana entera sin funcionar (1.14.5): con él no se compila.
    if (rel.endsWith('.js')) execFileSync(process.execPath, ['--check', to], { stdio: 'inherit' });
  }
  // electron-updater, para que la versión instalada se actualice. El portable lo lleva también, pero no lo usa.
  fs.cpSync(path.join(installRuntime(), 'node_modules'), path.join(STAGE, 'node_modules'), { recursive: true });
  // La marca que lee lib/runtime.js para saber que es la edición avanzada.
  if (ADVANCED) fs.writeFileSync(path.join(STAGE, 'edition.json'), JSON.stringify({ edition: 'avanzada' }));
  fs.writeFileSync(path.join(STAGE, 'package.json'), JSON.stringify({
    name: ADVANCED ? 'multitracker-avanzado' : 'multitracker', productName: NAME, version: VERSION,
    description: 'Item and Dead God progress tracker for The Binding of Isaac: Repentance+',
    author: 'Mafla', license: 'MIT', main: 'desktop/main.js',
    dependencies: { 'electron-updater': ELECTRON_UPDATER },
  }, null, 2));
  return tracked.length;
}

function builderConfig() {
  return {
    appId: ADVANCED ? 'io.github.maflatv.multitracker.avanzado' : 'io.github.maflatv.multitracker',
    productName: NAME,
    copyright: 'Copyright (c) 2026 Mafla',
    electronVersion: ELECTRON,
    // Por defecto electron-builder excluye la carpeta build/ del paquete, y ahí está el icono de las ventanas.
    directories: { app: STAGE, output: OUT, buildResources: path.join(WORK, 'resources') },
    files: ['**/*'],
    asar: true,
    npmRebuild: false,
    win: { target: [{ target: 'nsis', arch: ['x64'] }, { target: 'portable', arch: ['x64'] }], icon: path.join(STAGE, 'build', 'icon.ico') },
    // Instalador para el usuario, sin permisos de administrador. Se puede elegir la carpeta. Desinstalar no borra los
    // ajustes (%APPDATA%\MultiTracker). En el idioma de Windows, entre los cinco de MultiTracker.
    nsis: {
      oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: NAME,
      deleteAppDataOnUninstall: false, artifactName: SETUP,
      multiLanguageInstaller: true, installerLanguages: ['en_US', 'es_ES', 'fr_FR', 'pt_BR', 'ru_RU'],
    },
    portable: { artifactName: PORTABLE },
    // AppImage: un solo archivo que se abre sin instalar. Sus ajustes van en ~/.config/MultiTracker.
    linux: {
      target: [{ target: 'AppImage', arch: ['x64'] }], icon: path.join(STAGE, 'build', 'icon.png'),
      category: 'Game', executableName: FILE_NAME.toLowerCase(), artifactName: APPIMAGE,
      synopsis: 'Item and Dead God progress tracker for The Binding of Isaac: Repentance+',
    },
    // De aquí lee la versión instalada dónde buscar actualizaciones (app-update.yml). Esto no publica nada.
    // La edición avanzada no se publica: sin esto no busca las actualizaciones de la normal.
    publish: ADVANCED ? null : [{ provider: 'github', owner: REPO.owner, repo: REPO.repo }],
  };
}

async function main() {
  // Se vacía dist/ salvo userdata/: los ajustes de quien prueba el portable desde ahí.
  fs.mkdirSync(DIST, { recursive: true });
  for (const f of fs.readdirSync(DIST)) if (f !== 'userdata') fs.rmSync(path.join(DIST, f), { recursive: true, force: true });
  fs.rmSync(OUT, { recursive: true, force: true });
  installTools();
  console.log(`${stage()} archivos incluidos`);

  const configFile = path.join(WORK, 'electron-builder.json');
  fs.writeFileSync(configFile, JSON.stringify(builderConfig(), null, 2));
  run(process.execPath, [path.join(WORK, 'node_modules', 'electron-builder', 'cli.js'), LINUX ? '--linux' : '--win', '--projectDir', STAGE, '--config', configFile, '--publish', 'never']);

  if (LINUX) {
    for (const f of [APPIMAGE, ...(ADVANCED ? [] : ['latest-linux.yml'])]) fs.copyFileSync(path.join(OUT, f), path.join(DIST, f));
    fs.chmodSync(path.join(DIST, APPIMAGE), 0o755);
    console.log(`Listo en ${DIST}: ${APPIMAGE}${ADVANCED ? ' (edición avanzada, solo para uso local)' : ' y latest-linux.yml, para la release'}.`);
    return;
  }
  for (const f of [PORTABLE, SETUP, ...(ADVANCED ? [] : [`${SETUP}.blockmap`, 'latest.yml'])]) fs.copyFileSync(path.join(OUT, f), path.join(DIST, f));
  if (ADVANCED) {
    console.log(`Listo en ${DIST}: ${SETUP} y ${PORTABLE} (edición avanzada, solo para uso local).`);
    return;
  }

  // El .exe ya lleva dentro las licencias de Electron y Chromium; el .zip las incluye también a la vista.
  const pack = path.join(WORK, 'pack');
  fs.rmSync(pack, { recursive: true, force: true });
  fs.mkdirSync(pack);
  fs.copyFileSync(path.join(DIST, PORTABLE), path.join(pack, PORTABLE));
  fs.copyFileSync(path.join(__dirname, 'LEEME.txt'), path.join(pack, 'LEEME.txt'));
  fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(pack, 'LICENSE.txt'));
  fs.copyFileSync(path.join(ROOT, 'data', 'LICENSE-RebirthItemTracker.txt'), path.join(pack, 'LICENSE-RebirthItemTracker.txt'));
  const unpacked = path.join(OUT, 'win-unpacked');
  fs.copyFileSync(path.join(unpacked, 'LICENSE.electron.txt'), path.join(pack, 'LICENSE-Electron.txt'));
  fs.copyFileSync(path.join(unpacked, 'LICENSES.chromium.html'), path.join(pack, 'LICENSES-Chromium.html'));
  const zip = path.join(DIST, ZIP);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Compress-Archive -Path (Join-Path $env:PACK "*") -DestinationPath $env:ZIP -Force'], { stdio: 'inherit', env: { ...process.env, PACK: pack, ZIP: zip } });

  console.log(`Listo en ${DIST}:`);
  for (const f of fs.readdirSync(DIST).filter(f => fs.statSync(path.join(DIST, f)).isFile())) console.log(`  ${f}`);
  console.log(`Estos cinco archivos van en la release v${VERSION} (latest.yml es imprescindible).`);
}

main().catch(e => { console.error(e.message || e); process.exit(1); });
