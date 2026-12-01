// Macs with Apple Silicon refuse to run apps with no signature at all ("app is damaged").
// Without a paid Apple Developer ID, an ad-hoc signature is the next best thing:
// the app opens after the user allows it once in System Settings › Privacy & Security.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function (context) {
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.app');
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
};
