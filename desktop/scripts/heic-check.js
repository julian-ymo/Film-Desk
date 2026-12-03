// Build step: checks a HEIC test file made by the build (camera details readable by heic.js).
// node scripts/heic-check.js file.heic
'use strict';
const fs = require('fs');
const { sniff, metadata } = require('../heic.js');
const b = fs.readFileSync(process.argv[2]);
const m = metadata(b);
const camera = !!(m.exif && /LumoraTest/.test(m.exif.toString('latin1')));
console.log(JSON.stringify({ file: process.argv[2], bytes: b.length, heic: sniff(b), exif: m.exif ? m.exif.length : 0, camera, icc: m.icc ? m.icc.length : 0 }));
if (!sniff(b) || !camera) { console.log('HEIC sample check FAILED'); process.exit(1); }
