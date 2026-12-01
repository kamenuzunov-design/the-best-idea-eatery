export const GA_MEASUREMENT_ID = 'G-756QH284JD';

/**
 * Updates Google Analytics Consent Mode when the user accepts or declines GDPR consent.
 */
export function updateAnalyticsConsent(granted) {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  window.gtag('consent', 'update', {
    analytics_storage: granted ? 'granted' : 'denied'
  });
}

/**
 * Sends a GA4 page_view event for SPA client-side route transitions.
 */
export function trackPageView(path) {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
  window.gtag('event', 'page_view', {
    send_to: GA_MEASUREMENT_ID,
    page_path: path,
    page_location: window.location.href,
    page_title: document.title
  });
}
