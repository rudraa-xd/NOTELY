const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

/**
 * `import { z } from 'zod'` also pulls in zod's error messages for every language, about a tenth of
 * the JavaScript bundle. The app only uses English, so that list is replaced by the English file.
 */
const resolve = (context, moduleName, platform) => {
  const found = context.resolveRequest(context, moduleName, platform);
  const all = path.join('zod', 'v4', 'locales', 'index.');
  if (found.type !== 'sourceFile' || !found.filePath.includes(all)) return found;
  return { type: 'sourceFile', filePath: found.filePath.replace(/index(\.c?js)$/, 'en$1') };
};
config.resolver.resolveRequest = resolve;

module.exports = config;
