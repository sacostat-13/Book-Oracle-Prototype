// src/lib/native/shareShim.js — v0.80
//
// Android's web view has no navigator.share, so in the apps every share button
// would fall back to "copied". Rather than teach each caller about Capacitor,
// the apps get a navigator.share / navigator.canShare backed by the native
// share sheet (@capacitor/share). shareService.js, ShareModal and
// ShareMomentModal keep their web code untouched.
//
// Files (share-card PNGs) are written to the app's cache first, because the
// native sheet shares file paths, not Blobs. The cache is the OS's to clear.

import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function cacheFile(file) {
  const safeName = (file.name || 'share.png').replace(/[^\w.-]+/g, '-');
  const { uri } = await Filesystem.writeFile({
    path: `share/${Date.now()}-${safeName}`,
    data: await blobToBase64(file),
    directory: Directory.Cache,
    recursive: true,
  });
  return uri;
}

async function nativeShare({ title, text, url, files } = {}) {
  const paths = [];
  for (const file of files || []) paths.push(await cacheFile(file));
  try {
    await Share.share({
      title,
      text,
      url,
      files: paths.length ? paths : undefined,
      dialogTitle: title,
    });
  } catch (err) {
    // Callers treat AbortError as "closed the sheet" (shareService.js).
    if (/cancel/i.test(err?.message || '')) throw new DOMException('Share canceled', 'AbortError');
    throw err;
  }
}

function nativeCanShare(data) {
  if (!data) return false;
  const files = data.files || [];
  return files.every((f) => f instanceof Blob) && (files.length > 0 || !!data.url || !!data.text);
}

export function installShareShim() {
  Object.defineProperty(navigator, 'share', { value: nativeShare, configurable: true, writable: true });
  Object.defineProperty(navigator, 'canShare', { value: nativeCanShare, configurable: true, writable: true });
}
