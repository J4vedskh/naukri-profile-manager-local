import { resolve } from 'node:path';
import { readLocalBytes } from './local-files.mjs';
import { readLocalConfig } from './local-config.mjs';

try {
  if(process.argv.length!==3)throw new Error('One pending file required');
  const filename=resolve(process.argv[2]);
  readLocalBytes(filename,256*1024,true,false);
  readLocalConfig(filename);
  console.log('Private configuration validated. No values were displayed or network requests made.');
}catch{console.error('Private configuration validation failed. No values were displayed.');process.exitCode=1}
