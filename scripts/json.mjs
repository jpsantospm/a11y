// @ts-check
import { readFileSync } from 'node:fs';

/** Parsed JSON of a file, or null when it is missing or broken. @param {string} path @returns {any} */
export function readJson(path) { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } }
