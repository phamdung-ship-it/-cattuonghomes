import './globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import type { ReactNode } from 'react';
import { themeBootScript } from '@home/ui';

export const metadata: Metadata = { title: 'ERP Khối Home — Cát Tường' };

/**
 * After a deploy, a page left open still asks for the old build's chunks, which the new server no longer has. Reload
 * once onto the new build instead of showing an error; the stamp stops a loop if the reload does not cure it.
 * No regex with a slash in it: the template literal drops the backslash of «\/» and the rest became a comment.
 */
const staleBuildScript = `(function(){var k='home-stale-reload';function stale(m){return /ChunkLoadError|Loading chunk|Loading CSS chunk|dynamically imported module/i.test(m||'')}function go(){var t=+sessionStorage.getItem(k)||0;if(Date.now()-t<30000)return;sessionStorage.setItem(k,String(Date.now()));location.reload()}window.addEventListener('error',function(e){var s=e.target;if(s&&(s.tagName==='SCRIPT'||s.tagName==='LINK')&&(s.src||s.href||'').indexOf('/_next/static/')>-1)go();else if(stale(e.message))go()},true);window.addEventListener('unhandledrejection',function(e){var r=e.reason;if(stale(r&&(r.name+' '+r.message)))go()})})();`;

const inter = Inter({ subsets: ['latin', 'vietnamese'], variable: '--font-inter', display: 'swap' });

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The boot script sets data-theme before React hydrates, so the attribute differs by design.
    <html lang="vi" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <script dangerouslySetInnerHTML={{ __html: staleBuildScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
