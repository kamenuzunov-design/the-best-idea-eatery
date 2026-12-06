import React from 'react';
import { useTheme } from '../../context/ThemeContext';
import GDPRConsent from '../GDPRConsent';
import AdBanner from '../AdBanner';
import Header from '../Header';
import Navigation from '../Navigation';
import DesktopHeader from '../DesktopHeader';
import DesktopFooter from '../DesktopFooter';
import EditorialDesktopHeader from './EditorialDesktopHeader';
import EditorialMobileShell from './EditorialMobileShell';
import FreshMarketMobileNav from './FreshMarketMobileNav';

const AppShell = ({ children }) => {
  const { templateId } = useTheme();

  if (templateId === 'editorial-bistro') {
    return (
      <div className="relative flex min-h-screen w-full flex-col overflow-x-clip max-w-md lg:max-w-[1360px] mx-auto border-x border-brand-border pb-20 lg:pb-0 bg-background-dark">
        <GDPRConsent />
        <div className="hidden lg:block relative z-50">
          <EditorialDesktopHeader />
        </div>
        <EditorialMobileShell>
          <main className="flex-1 w-full min-w-0 flex flex-col">
            {children}
          </main>
          <AdBanner />
          <div className="hidden lg:block">
            <DesktopFooter />
          </div>
        </EditorialMobileShell>
      </div>
    );
  }

  if (templateId === 'fresh-market') {
    return (
      <div className="relative flex min-h-screen w-full flex-col overflow-x-clip max-w-md lg:max-w-[1440px] mx-auto shadow-2xl border-x border-brand-border/40 pb-28 lg:pb-0 bg-background-dark">
        <GDPRConsent />
        <FreshMarketMobileNav />
        <div className="hidden lg:block sticky top-0 z-50">
          <DesktopHeader />
        </div>
        <main className="flex-1 w-full min-w-0 flex flex-col">
          {children}
        </main>
        <AdBanner />
        <div className="hidden lg:block">
          <DesktopFooter />
        </div>
      </div>
    );
  }

  // Default: artisan-gold
  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-x-clip max-w-md lg:max-w-[1440px] mx-auto shadow-2xl border-x border-primary/10 lg:border-brand-border/40 pb-24 lg:pb-0 bg-background-dark">
      <GDPRConsent />
      <div className="lg:hidden sticky top-0 z-50">
        <Header />
      </div>
      <div className="hidden lg:block sticky top-0 z-50">
        <DesktopHeader />
      </div>

      <main className="flex-1 w-full min-w-0 flex flex-col">
        {children}
      </main>

      <AdBanner />
      <div className="lg:hidden">
        <Navigation />
      </div>
      <div className="hidden lg:block">
        <DesktopFooter />
      </div>
    </div>
  );
};

export default AppShell;
