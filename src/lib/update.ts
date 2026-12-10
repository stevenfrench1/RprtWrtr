import { useEffect, useState } from 'react';

/*
 * A tab left open keeps running the version it loaded, even after a fix goes live. Each build names its
 * main script after its contents (index-<hash>.js), so the page asks its own address which script is
 * live now and offers a reload when it is not the one running. Only the app's own address is asked,
 * as the Content Security Policy allows; nothing about the teacher's work is sent.
 */

/** The main script a page of the built app loads, e.g. "index-CtT36jrA.js"; null in development. */
export const bundleOf = (html: string): string | null => /\bindex-[\w-]+\.js\b/.exec(html)?.[0] ?? null;

const running = () => [...document.scripts].map((s) => bundleOf(s.src)).find(Boolean) ?? null;

/** True once a newer version of the app is live than the one this tab is running. */
export function useNewVersion(): boolean {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    const mine = running();
    if (!mine) return;
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const res = await fetch(`${new URL('./', location.href).href}?v=${Date.now()}`, { cache: 'no-store' });
        const live = res.ok ? bundleOf(await res.text()) : null;
        if (live && live !== mine) setNewer(true);
      } catch {
        // Offline or the file opened from disk: try again later.
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(check, 5 * 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    void check();
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return newer;
}
