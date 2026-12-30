// The texts of the app stand beside those of the gateway pages, outside this folder.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../../gateway/texts')];
module.exports = config;
