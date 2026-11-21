const fs = require('fs');
const path = require('path');

/**
 * Custom afterPack hook for electron-builder on Windows.
 * Uses rcedit directly to embed electron/icon.ico & version metadata
 * while keeping win.signAndEditExecutable = false so winCodeSign symlink
 * extraction errors never break GitHub Actions builds.
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const projectDir = context.packager && context.packager.projectDir ? context.packager.projectDir : process.cwd();
  const productFilename =
    (context.packager && context.packager.appInfo && context.packager.appInfo.productFilename) ||
    'Agha POS';
  const exePath = path.join(context.appOutDir, `${productFilename}.exe`);
  const iconPath = path.join(projectDir, 'electron', 'icon.ico');

  if (!fs.existsSync(exePath)) {
    console.warn(`[afterPack] Executable not found at ${exePath}, skipping rcedit.`);
    return;
  }

  try {
    const mod = await import('rcedit');
    const rcedit =
      typeof mod === 'function'
        ? mod
        : typeof mod.rcedit === 'function'
        ? mod.rcedit
        : typeof mod.default === 'function'
        ? mod.default
        : null;

    if (!rcedit) {
      console.warn('[afterPack] rcedit function unavailable, skipping icon embed.');
      return;
    }

    const opts = {
      'file-version': '1.0.0',
      'product-version': '1.0.0',
      'version-string': {
        CompanyName: 'Agha Pizza & Food Centre',
        FileDescription: 'Agha POS Desktop & Silent 80mm Printer Bridge',
        ProductName: 'Agha POS',
        InternalName: 'Agha POS',
        OriginalFilename: `${productFilename}.exe`,
      },
    };

    if (fs.existsSync(iconPath)) {
      opts.icon = iconPath;
    }

    await rcedit(exePath, opts);
    console.log(`[afterPack] Embedded icon & metadata into ${exePath}`);
  } catch (err) {
    console.warn(`[afterPack] Non-fatal rcedit warning: ${err && err.message ? err.message : err}`);
  }
};
