import { requireOptionalNativeModule } from 'expo';

/**
 * Voice recording, photo/file picking and copying need parts that only exist in
 * the newest app build. Phones still on an older build get the same update, so
 * these load only when the phone has them (otherwise the button explains to update).
 */
type AudioMod = typeof import('expo-audio');
type PickerMod = typeof import('expo-image-picker');
type DocMod = typeof import('expo-document-picker');
type ClipMod = typeof import('expo-clipboard');

function load<T>(native: string, get: () => T): T | null {
  try { return requireOptionalNativeModule(native) ? get() : null; } catch { return null; }
}

export const Audio: AudioMod | null = load('ExpoAudio', () => require('expo-audio') as AudioMod);
export const Picker: PickerMod | null = load('ExponentImagePicker', () => require('expo-image-picker') as PickerMod);
export const Docs: DocMod | null = load('ExpoDocumentPicker', () => require('expo-document-picker') as DocMod);
export const Clip: ClipMod | null = load('ExpoClipboard', () => require('expo-clipboard') as ClipMod);

export const NEEDS_UPDATE = 'Update the GLE Movies app to use this. Get the newest version at glemovies.com/app.';
