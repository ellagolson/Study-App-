export interface VoiceOption {
  name: string;
  lang: string;
  localService: boolean;
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function listVoices(): VoiceOption[] {
  if (!isSpeechSupported()) return [];
  const voices = window.speechSynthesis.getVoices();
  return voices
    .map((v) => ({ name: v.name, lang: v.lang, localService: v.localService }))
    .sort((a, b) => {
      const aEn = a.lang.toLowerCase().startsWith('en') ? 0 : 1;
      const bEn = b.lang.toLowerCase().startsWith('en') ? 0 : 1;
      if (aEn !== bEn) return aEn - bEn;
      return a.name.localeCompare(b.name);
    });
}

export function stopSpeaking(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore speech cancel errors on older mobile browsers
  }
}

export function speakText(text: string, opts?: { voiceName?: string; rate?: number }): void {
  if (!isSpeechSupported() || !text.trim()) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = Math.max(0.5, Math.min(2.0, opts?.rate ?? 1.0));
    if (opts?.voiceName) {
      const match = window.speechSynthesis.getVoices().find((v) => v.name === opts.voiceName);
      if (match) {
        utterance.voice = match;
        utterance.lang = match.lang;
      }
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    // gracefully ignore blocked autoplay
  }
}
