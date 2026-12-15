import { Outlet, useLocation } from 'react-router-dom';
import Footer from './Footer';
import CookieConsentManager from './legal/CookieConsentManager';
import { useCookieConsentRecord } from '../services/cookieConsent';

export default function RootLayout() {
  const { pathname } = useLocation();
  const hasChoice = useCookieConsentRecord() !== null;

  return (
    <>
      {/* Reserve space for the banner so page content and the footer stay readable above it. */}
      <div className={hasChoice ? undefined : 'pb-72 sm:pb-40'}>
        <Outlet />
        <Footer variant={pathname === '/' ? 'marketing' : 'compact'} />
      </div>
      <CookieConsentManager />
    </>
  );
}
