import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { direction, readPreferences } from '@erp/i18n';
import { MarketingFrame, PreferencesProvider } from '@erp/ui';
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './global.css';
import '@erp/ui/styles.css';

export const metadata: Metadata = { title: 'ERP Platform' };

export default async function Layout({ children }: { children: ReactNode }) {
  const store = await cookies();
  const { locale, theme } = readPreferences(store.get('erp_locale')?.value, store.get('erp_theme')?.value);
  return (
    <html lang={locale} dir={direction(locale)} data-theme={theme} data-surface="website">
      <body><PreferencesProvider initial={{ locale, theme }}><MarketingFrame>{children}</MarketingFrame></PreferencesProvider></body>
    </html>
  );
}
