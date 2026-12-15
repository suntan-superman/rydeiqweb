import articles from './seo-articles.json';

export const MEASUREMENT_ID = 'G-DJ9W29062Q';
export const CONSENT_KEY = 'anyryde-web-analytics-consent-v1';
const ORIGIN = 'https://anyryde.com';
const ATTRIBUTION_KEY = 'anyryde-web-campaign-attribution-v1';

const publicPages = new Set([
  '/', '/about', '/how-it-works', '/for-riders', '/for-drivers',
  '/business-solutions', '/safety', '/support', '/get-started', '/register',
  '/founding-drivers', '/our-story/', '/articles/', '/privacy', '/terms',
  '/cookies', '/sms-terms',
]);
const articleByPath = new Map(articles.map(article => [article.path, article.slug]));
const campaignKeys = new Set(['source', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'campaign_id']);
const ctaLocations = new Set(['hero', 'content', 'founding', 'form', 'contact']);
const ctaTypes = new Set(['rider', 'driver', 'interest_list', 'support', 'partnerships']);

let configured = false;
let lastPagePath = null;
let lastPageLocation = '';
let sessionConsent = null;

export function publicAnalyticsPath(pathname) {
  if (typeof pathname !== 'string' || !pathname.startsWith('/')) return null;
  const path = pathname.replace(/\/+$/, '') || '/';
  const canonical = path === '/articles' || path === '/our-story' || articleByPath.has(`${path}/`) ? `${path}/` : path;
  return publicPages.has(canonical) || articleByPath.has(canonical) ? canonical : null;
}

export function readAnalyticsConsent() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(CONSENT_KEY) || 'null');
    return stored && typeof stored.analytics === 'boolean' ? {analytics: stored.analytics, decided: true} : sessionConsent || {analytics: false, decided: false};
  } catch {
    return sessionConsent || {analytics: false, decided: false};
  }
}

function approvedHost() {
  return window.location.protocol === 'https:' && ['anyryde.com', 'www.anyryde.com'].includes(window.location.hostname.toLowerCase());
}

function safeSearch() {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of params) {
    if (!campaignKeys.has(key.toLowerCase()) || !/^[a-z\d _.-]{1,80}$/i.test(value) || /\d{10,}/.test(value)) return false;
  }
  return true;
}

function preserveCampaign() {
  const current = new URLSearchParams(window.location.search);
  if (current.size) {
    let saved = {};
    try { saved = JSON.parse(window.sessionStorage.getItem(ATTRIBUTION_KEY) || '{}'); } catch { /* Use current attribution. */ }
    for (const [key, value] of current) if (campaignKeys.has(key.toLowerCase()) && value.length <= 100 && !/@|\d{10,}/.test(value)) saved[key.toLowerCase()] = value;
    try { window.sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(saved)); } catch { /* Keep the form's current query if storage is unavailable. */ }
  }
}

function cleanTrackingUrl() {
  if (window.location.search || window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname);
}

export function campaignValue(search, key) {
  const direct = new URLSearchParams(search).get(key);
  if (direct) return direct;
  try { return JSON.parse(window.sessionStorage.getItem(ATTRIBUTION_KEY) || '{}')[key] || ''; } catch { return ''; }
}

function safeReferrer() {
  try { return document.referrer ? new URL(document.referrer).origin : ''; } catch { return ''; }
}

function clearAnalyticsCookies() {
  const names = new Set(['_ga', '_gid', '_gat']);
  document.cookie.split(';').forEach(cookie => {
    const name = cookie.split('=', 1)[0].trim();
    if (name.startsWith('_ga_')) names.add(name);
  });
  names.forEach(name => {
    document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
    document.cookie = `${name}=; Max-Age=0; Path=/; Domain=.anyryde.com; SameSite=Lax`;
  });
}

function disableAnalytics(clearCookies = false) {
  window[`ga-disable-${MEASUREMENT_ID}`] = true;
  if (typeof window.gtag === 'function') window.gtag('consent', 'update', {
    analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
  });
  if (clearCookies) clearAnalyticsCookies();
  lastPagePath = null;
}

export function saveAnalyticsConsent(analytics) {
  const choice = {analytics: analytics === true, advertising: false};
  sessionConsent = {analytics: choice.analytics, decided: true};
  try { window.localStorage.setItem(CONSENT_KEY, JSON.stringify(choice)); } catch { /* Keep this visit's choice in memory. */ }
  if (!choice.analytics) disableAnalytics(true);
  return sessionConsent;
}

function initializeTag() {
  const wasDisabled = window[`ga-disable-${MEASUREMENT_ID}`] === true;
  window[`ga-disable-${MEASUREMENT_ID}`] = false;
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function gtag() { window.dataLayer.push(arguments); };
  if (configured) {
    if (wasDisabled) window.gtag('consent', 'update', {analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'});
    return;
  }
  window.gtag('consent', 'default', {analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'});
  window.gtag('consent', 'update', {analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'});
  window.gtag('js', new Date());
  window.gtag('config', MEASUREMENT_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    page_location: `${ORIGIN}${publicAnalyticsPath(window.location.pathname)}`,
    page_referrer: safeReferrer(),
  });
  const script = document.createElement('script');
  script.id = 'anyryde-ga4-script';
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`;
  document.head.appendChild(script);
  configured = true;
}

export function syncPublicPageView(pathname, consentGranted) {
  const path = publicAnalyticsPath(pathname);
  if (path && approvedHost()) preserveCampaign();
  const eligible = !!path && approvedHost() && safeSearch();
  if (eligible) cleanTrackingUrl();
  if (!eligible || !consentGranted) {
    disableAnalytics();
    return false;
  }
  initializeTag();
  if (lastPagePath === path) return false;
  const location = `${ORIGIN}${path}`;
  const referrer = lastPageLocation || safeReferrer();
  window.gtag('set', {page_location: location, page_referrer: referrer});
  window.gtag('event', 'page_view', {page_path: path, page_location: location, page_referrer: referrer});
  const articleSlug = articleByPath.get(path);
  if (articleSlug) window.gtag('event', 'article_view', {page_path: path, article_slug: articleSlug});
  lastPagePath = path;
  lastPageLocation = location;
  return true;
}

export function trackPublicEvent(name, parameters = {}) {
  const path = publicAnalyticsPath(window.location.pathname);
  if (!path || !approvedHost() || !safeSearch() || !readAnalyticsConsent().analytics || window[`ga-disable-${MEASUREMENT_ID}`] || typeof window.gtag !== 'function') return false;
  if (!['rider_cta_click', 'driver_cta_click', 'contact_cta_click', 'generate_lead'].includes(name)) return false;
  const {cta_location: location, cta_type: type} = parameters;
  if (!ctaLocations.has(location) || !ctaTypes.has(type)) return false;
  if (name === 'generate_lead' && (path !== '/founding-drivers' || location !== 'form' || type !== 'interest_list')) return false;
  window.gtag('event', name, {page_path: path, cta_location: location, cta_type: type});
  return true;
}
