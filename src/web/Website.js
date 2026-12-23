import {UnsavedChanges} from './UnsavedChanges';
import Appearance from './Appearance';
import { onAuthStateChanged } from 'firebase/auth';
import { workspace } from './workspaceService';
import React, { lazy, Suspense, useEffect, useState } from 'react';
import {
  createBrowserRouter, RouterProvider,
  createRoutesFromElements,
  Route,
  Link,
  NavLink,
  Outlet,
  Navigate,
  useLocation,
} from 'react-router-dom';
import SeoMetadata from '../components/SeoMetadata';
import AnalyticsConsent from './AnalyticsConsent';
import {readAnalyticsConsent,saveAnalyticsConsent,syncPublicPageView,trackPublicEvent} from './publicAnalytics';
import {FoundingDrivers,OurStory} from './FoundingDrivers';
import {ArticlesIndex,ArticlePage} from './Articles';
import CampaignRedirect from './CampaignRedirect';
import './website.css';
const Account = lazy(() => import('./Workspace'));
const Ride = process.env.REACT_APP_STANDARD_DEMO === '1' ? lazy(() => import('../standard/StandardRideScreen')) : Closed;
const Privacy = lazy(() => import('../pages/PrivacyPolicyPage'));
const Terms = lazy(() => import('../pages/TermsOfServicePage'));
const Cookies = lazy(() => import('../pages/CookiePolicyPage'));
const Sms = lazy(() => import('../pages/SMSTermsPage'));
export const localMode = process.env.REACT_APP_STANDARD_DEMO === '1';
const pages = [
  [
    'how-it-works',
    'How It Works',
    'One request. Your choice of driver.',
    'Start with a pickup and destination. Eligible drivers can review the trip and send an offer.',
  ],
  [
    'for-riders',
    'For Riders',
    'Choose the ride that fits.',
    'Compare the complete passenger price before you choose. Your selected offer stays with the trip through to the receipt.',
  ],
  [
    'for-drivers',
    'For Drivers',
    'Put a price on your time.',
    'Consider the drive to pickup, passenger miles, energy and wear. Review estimated earnings before you submit your own fare.',
  ],
  [
    'business-solutions',
    'Business Solutions',
    'Plan transportation with us.',
    'We welcome inquiries from Bakersfield organizations about future transportation needs. Organizational booking is in development.',
  ],
  [
    'safety',
    'Safety',
    'Know who you’re riding with.',
    'Driver applications and supporting documents go through review. Declared capabilities need approval before they can be used.',
  ],
  [
    'about',
    'About',
    'Built around Bakersfield.',
    'AnyRyde started with one question: what if drivers could set their own fare and riders could choose between offers? Our first standard passenger pilot is planned for Bakersfield.',
  ],
  [
    'support',
    'Support',
    'How can we help?',
    'For account, application or ride questions, contact our support team. Leave sensitive identity and payment details out of your message.',
  ],
];
const steps = [
  [
    'Request a ride',
    'Enter your pickup and destination so drivers can consider the trip.',
  ],
  [
    'Compare offers',
    'See driver offers and the full passenger price side by side.',
  ],
  [
    'Choose a driver',
    'Select an offer and follow your ride through to its receipt.',
  ],
];
function Brand() {
  return (
    <Link className="brand" to="/">
      <img src="/images/anyryde.png" alt="" />
      AnyRyde
    </Link>
  );
}
function Frame() {
  const [open, set] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState(readAnalyticsConsent);
  const [session, setSession] = useState({ user: undefined });
  useEffect(() => {
    let active = true, unsubscribe;
    workspace().then(service => {
      if (!active) return;
      unsubscribe = onAuthStateChanged(service.auth, user => {
        setSession({ service, user, access: null });
        if (!user) return;
        service.call({ op: 'access' }).then(access => {
          if (active && service.auth.currentUser?.uid === user.uid) setSession({ service, user, access });
        }).catch(error => {
          if (active && service.auth.currentUser?.uid === user.uid) setSession({ service, user, error: error.message });
        });
      });
    }).catch(error => { if (active) setSession({ user: null, error: error.message }); });
    return () => { active = false; unsubscribe?.(); };
  }, []);
  const { pathname } = useLocation();
  useEffect(() => { syncPublicPageView(pathname, analyticsConsent.analytics); }, [pathname, analyticsConsent.analytics]);
  useEffect(() => {
    set(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  if (['/admin','/admin-dashboard'].includes(pathname.replace(/\/$/, ''))) return <Outlet context={session} />;
  return (
    <div className="arweb">
      <SeoMetadata />
      <AnalyticsConsent pathname={pathname} consent={analyticsConsent} open={privacyOpen} onOpen={() => setPrivacyOpen(true)} onClose={() => setPrivacyOpen(false)} onChoose={allowed => {setAnalyticsConsent(saveAnalyticsConsent(allowed));setPrivacyOpen(false);}} />
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header>
        <div className="bar">
          <Brand />
          <Appearance />
          <button
            className="menu"
            aria-expanded={open}
            aria-controls="site-nav"
            onClick={() => set(!open)}
          >
            Menu {open ? '−' : '+'}
          </button>
          <nav
            id="site-nav"
            className={open ? 'open' : ''}
            aria-label="Primary"
          >
            {pages.slice(0, 5).map(([p, n]) => (
              <NavLink key={p} to={'/' + p}>
                {n}
              </NavLink>
            ))}
            <NavLink to="/founding-drivers">Founding Drivers</NavLink>
             {session.user ? (
              <>
                <Link className="account-identity" to="/account">My account · <strong>{session.user.email || session.user.displayName}</strong></Link>
                {session.access?.admin && <NavLink className="btn" to="/admin">Operations</NavLink>}
              </>
            ) : session.user === null && <Link to="/login">Sign In</Link>}
            {!session.user && <Link className="btn" to="/get-started">Get Started ↗</Link>}
          </nav>
        </div>
      </header>
      <main id="content">
        <Outlet context={session} />
      </main>
      <footer>
        <Brand />
        <div>
          {[
            ...pages.slice(5).map(([p, n]) => [p === 'support' ? 'support/' : p, n]),
            ['founding-drivers','Founding Drivers'],['our-story/','Our Story'],['articles/','Guides'],
            ['terms', 'Terms'],
            ['privacy', 'Privacy'],
            ['cookies', 'Cookies'],
            ['sms-terms', 'SMS Terms'],
          ].map(([p, n]) => (
            <Link key={p} to={'/' + p}>
              {n}
            </Link>
          ))}
          <button className="analytics-privacy-link" type="button" onClick={() => setPrivacyOpen(true)}>Cookie Preferences</button>
        </div>
      </footer>
    </div>
  );
}
function Actions({location='content'}) {
  return (
    <div className="actions">
      <Link className="btn" to="/rider-onboarding" onClick={() => trackPublicEvent('rider_cta_click',{cta_location:location,cta_type:'rider'})}>
        Join as a rider ↗
      </Link>
      <Link className="btn alt" to="/driver-onboarding" onClick={() => trackPublicEvent('driver_cta_click',{cta_location:location,cta_type:'driver'})}>
        Become a driver ↗
      </Link>
    </div>
  );
}
function Steps() {
  return (
    <section className="steps">
      <div className="sectionhead">
        <h2>How it works</h2>
        <span>From request to pickup</span>
      </div>
      <div className="cards">
        {steps.map(([title, body], i) => (
          <article key={title}>
            <b className="stepnum">0{i + 1}</b>
            <h3>{title}</h3>
            <p>{body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
function Art() {
  return (
    <figure className="art">
      <img
        src="/images/bakersfield-drive.jpg"
        alt="Illustration of a teal sedan on a palm-lined Bakersfield street"
      />
      <figcaption>
        BAKERSFIELD <span>CALIFORNIA</span>
      </figcaption>
    </figure>
  );
}
function Home() {
  return (
    <>
      <div className="hero">
        <div>
          <span className="pilot">
            <i /> Bakersfield pilot · Pre-launch
          </span>
          <h1>
            Your ride.
            <br />
            <em>Your choice.</em>
          </h1>
          <p>
            Drivers set their fares. Riders choose their drivers. Everyone knows
            the price.
          </p>
          <Actions location="hero" />
        </div>
        <Art />
      </div>
      <Steps />
      <section className="band"><h2>Help shape the first chapter.</h2><p>Drivers can join the free Founding Driver interest list during pre-launch testing.</p><Link to="/founding-drivers" onClick={() => trackPublicEvent('driver_cta_click',{cta_location:'content',cta_type:'interest_list'})}>Explore the Founding Driver Program →</Link></section>
      <section className="band">
        <h2>A fare you can review.</h2>
        <p>
          Drivers see estimated operating costs. Riders see the full offer
          before they choose. Public booking will open after pilot approval.
        </p>
        <Link to="/for-drivers">Explore driver pricing →</Link>
      </section>
    </>
  );
}
function Info({ item: [slug, label, title, description] }) {
  return (
    <>
      <section className="intro">
        <small>{label}</small>
        <h1>{title}</h1>
        <p>{description}</p>
        {slug === 'business-solutions' ? (
          <a
            className="btn"
            href="mailto:partners@rydealong.com?subject=Bakersfield%20transportation%20inquiry"
            onClick={() => trackPublicEvent('contact_cta_click',{cta_location:'contact',cta_type:'partnerships'})}
          >
            Email partnerships ↗
          </a>
        ) : slug === 'support' ? (
          <a className="btn" href="mailto:support@rydealong.com" onClick={() => trackPublicEvent('contact_cta_click',{cta_location:'contact',cta_type:'support'})}>
            Email support ↗
          </a>
        ) : (
          <Actions />
        )}
      </section>
      {slug === 'how-it-works' ? (
        <Steps />
      ) : (
        <section className="band">
          <h2>
            {slug === 'for-drivers'
              ? 'Your estimate before you bid'
              : 'Bakersfield pilot'}
          </h2>
          <p>
            {slug === 'for-drivers'
              ? 'Adjust fuel efficiency and energy price to match your vehicle. Operating costs and hourly earnings are estimates before taxes. Drivers can decline an invitation. Reliability review applies to commitments after award.'
              : 'Standard passenger rides are in pre-launch development. Registration does not confirm trip availability.'}
          </p>
        </section>
      )}
    </>
  );
}
function Closed() {return <section className="intro"><small>Bakersfield pilot</small><h1>Registration is not open yet.</h1><p>Public accounts and ride booking will open after pilot approval.</p><Link className="btn" to="/support/">Contact support</Link></section>}
function Start() {
  return (
    <section className="intro">
      <small>Get started</small>
      <h1>How will you ride?</h1>
      <p>{localMode?'Register your interest in the Bakersfield pilot.':'Learn about rider and driver registration for the upcoming pilot.'}</p>
      <Actions />
      {localMode && (
        <Link to="/standard-ride">Open local ride simulation →</Link>
      )}
    </section>
  );
}
function Standard() {
  return localMode ? (
    <div className="workspace">
      <Ride />
    </div>
  ) : (
    <Navigate to="/for-riders" replace />
  );
}
function routes() {
  return (
    <>
      <Route element={<Frame />}>
        <Route index element={<Home />} />
        <Route path="founding-drivers" element={<FoundingDrivers />} />
        <Route path="our-story" element={<OurStory />} />
        <Route path="articles" element={<ArticlesIndex />} />
        <Route path="articles/:slug" element={<ArticlePage />} />
        {pages.map((item) => (
          <Route key={item[0]} path={item[0]} element={<Info item={item} />} />
        ))}
        <Route path="contact" element={<Navigate to="/support/" replace />} />
        <Route path="compare" element={<Navigate to="/about" replace />} />
        <Route path="press" element={<Navigate to="/support/" replace />} />
        <Route path="privacy" element={<Privacy />} />
        <Route path="terms" element={<Terms />} />
        <Route path="cookies" element={<Cookies />} />
        <Route path="sms-terms" element={<Sms />} />
        <Route path="register" element={<Start />} />
        <Route path="get-started" element={<Start />} />
        <Route path="standard-ride" element={<Standard />} />
        {[
          'login',
          'account',
          'driver-onboarding',
          'rider-onboarding',
          'admin',
          'admin-dashboard',
        ].map((path) => (
          <Route
            path={path}
            key={path}
            element={<Account key={path} mode={path} />}
          />
        ))}
        {['admin-setup', 'admin/analytics', 'medical-portal'].map((path) => (
          <Route
            key={path}
            path={path}
            element={<Navigate to="/support/" replace />}
          />
        ))}
        <Route path="request-ride" element={<Standard />} />
        <Route path=":campaignSlug" element={<CampaignRedirect />} />
      </Route>
      <Route
        path="*"
        element={<Navigate to="/" replace />}
      />
    </>
  );
}
const router=createBrowserRouter([{id:"guarded-site",element:<UnsavedChanges><Suspense fallback={<p role="status">Loading AnyRyde…</p>}><Outlet /></Suspense></UnsavedChanges>,children:createRoutesFromElements(routes())}]);
export default function Website(){return <RouterProvider router={router}/>;}
