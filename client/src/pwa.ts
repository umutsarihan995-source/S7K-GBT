let deferredPrompt: (Event & { prompt?: () => Promise<void>; userChoice?: Promise<{ outcome: string }> }) | null = null;

export function initInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as never;
    window.dispatchEvent(new Event('s7-installable'));
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
  });
}

export function canInstall(): boolean {
  return Boolean(deferredPrompt);
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone = window.matchMedia('(display-mode: standalone)').matches;
  return standalone || Boolean((navigator as unknown as { standalone?: boolean }).standalone);
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferredPrompt;
  const prompt = event?.prompt;
  if (!event || !prompt) return 'unavailable';
  deferredPrompt = null;
  await prompt.call(event);
  const choice = await event.userChoice;
  return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
}
