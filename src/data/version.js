/* global __RELEASE_VERSION__ */
// src/data/version.js — v0.79
// The current release label, read from releases.js's CURRENT_VERSION at build
// time (vite.config.js). Bump the version there, as always; this follows.
// Importing this instead of releases.js keeps the release notes, every past
// release in both languages, out of the main bundle.
export const CURRENT_VERSION = __RELEASE_VERSION__;
