import fs from 'node:fs';
import { rosetteSvg, iconSvg } from '../src/art.js';
const dir = new URL('../public/icons/', import.meta.url);
fs.writeFileSync(new URL('rosette.svg', dir), rosetteSvg);
fs.writeFileSync(new URL('icon.svg', dir), iconSvg(64, 14));
