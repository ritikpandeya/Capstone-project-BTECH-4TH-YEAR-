// Detects whether the UI runs in a browser or inside a Capacitor shell (Android / iOS).
// Capacitor injects window.Capacitor at runtime, so no @capacitor/core import is needed here.
const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;

export const isNative = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
export const platform = isNative ? cap.getPlatform() : 'web'; // 'android' | 'ios' | 'web'
export const isAndroid = platform === 'android';
export const isIOS = platform === 'ios';

// Browsers on a phone (no Capacitor) are still useful to detect for guidance text
const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
export const isIOSDevice = isIOS || /iPhone|iPad|iPod/i.test(ua);
export const isAndroidDevice = isAndroid || /Android/i.test(ua);

export const platformLabel = isNative ? (isIOS ? 'iOS app' : 'Android app') : 'Web';
