import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import articles from '../web/seo-articles.json';

const ORIGIN = 'https://anyryde.com';
const publicPages = {
  '/articles/': ['AnyRyde Guides: Ride Bidding and Driver Costs | AnyRyde', 'Read AnyRyde guides to ride bidding, rideshare driver expenses and estimating trip costs before making an offer.'],
  '/articles/how-ride-bidding-works/': ['How Ride Bidding Works for Riders and Drivers | AnyRyde', 'Learn how ride bidding lets riders propose a fare, drivers choose whether to make an offer, and riders compare prices before selecting a ride.'],
  '/articles/rideshare-driver-costs-explained/': ['Rideshare Driver Costs: Gas, Wear and Trip Earnings | AnyRyde', 'Understand rideshare driver expenses, including fuel, maintenance, depreciation, pickup miles and fees, with a practical trip earnings example.'],
  '/articles/estimate-ride-cost-before-accepting/': ['Estimate Rideshare Trip Costs Before Accepting | AnyRyde', 'Calculate pickup miles, fuel, vehicle wear, fees and time before accepting a rideshare trip. Learn how to estimate a minimum workable driver fare.'],
  '/how-it-works': ['How It Works | AnyRyde', 'Explore how it works for the AnyRyde Bakersfield pilot.'],
  '/for-riders': ['For Riders | AnyRyde', 'Explore for riders for the AnyRyde Bakersfield pilot.'],
  '/for-drivers': ['For Drivers | AnyRyde', 'Explore for drivers for the AnyRyde Bakersfield pilot.'],
  '/business-solutions': ['Business Solutions | AnyRyde', 'Explore business solutions for the AnyRyde Bakersfield pilot.'],
  '/safety': ['Safety | AnyRyde', 'Explore safety for the AnyRyde Bakersfield pilot.'],
  '/support': ['Support | AnyRyde', 'Explore support for the AnyRyde Bakersfield pilot.'],
  '/get-started': ['Get Started | AnyRyde', 'Explore get started for the AnyRyde Bakersfield pilot.'],
  '/founding-drivers': ['Founding Driver Program | AnyRyde', 'Your car. Your time. Your price. Join the free AnyRyde Founding Driver interest list for the Bakersfield pre-launch pilot.'],
  '/our-story': ['Our Story | AnyRyde', 'The ride from Denver International Airport to Greeley that inspired a transportation marketplace with more driver pricing control.'],

  '/': [
    'AnyRyde | A Fairer, More Transparent Ride Marketplace',
    'Explore AnyRyde, a ride marketplace designed to give riders clear choices and drivers more control through competitive ride bidding.',
  ],
  '/about': [
    'About AnyRyde | Fair, Transparent Rides',
    'Learn about AnyRyde’s approach to fairer ride options, transparent choices, and a ride marketplace built around riders and drivers.',
  ],
  '/contact': [
    'Contact AnyRyde',
    'Contact AnyRyde for help with the ride marketplace, rider and driver accounts, or general questions.',
  ],
  '/careers': [
    'Careers at AnyRyde',
    'Explore opportunities to help build a more transparent ride marketplace for riders and drivers.',
  ],
  '/press': [
    'AnyRyde News and Press',
    'Company news, announcements, and press information from AnyRyde.',
  ],
};

function setMeta(key, content, attribute = 'name') {
  let node = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!node) {
    node = document.createElement('meta');
    node.setAttribute(attribute, key);
    document.head.appendChild(node);
  }
  node.setAttribute('content', content);
}

export default function SeoMetadata() {
  const { pathname } = useLocation();

  useEffect(() => {
    const path = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
    const article = articles.find(item => item.path === path + '/');
    const canonicalPath = article || path === '/articles' ? path + '/' : path;
    const metadata = publicPages[canonicalPath];
    const [title, description] = metadata || ['AnyRyde', 'AnyRyde ride marketplace.'];
    const canonical = `${ORIGIN}${canonicalPath}`;

    document.title = title;
    setMeta('description', description);
    setMeta('robots', metadata ? 'index, follow' : 'noindex, nofollow');
    setMeta('og:title', title, 'property');
    setMeta('og:description', description, 'property');
    setMeta('og:url', canonical, 'property');
    setMeta('og:image', `${ORIGIN}/images/bakersfield-drive.jpg`, 'property');
    setMeta('twitter:image', `${ORIGIN}/images/bakersfield-drive.jpg`);
    setMeta('twitter:card', 'summary_large_image');

    let link = document.head.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = canonical;
    document.querySelectorAll('script[data-anyryde-article]').forEach(node => node.remove());
    if (article) {
      const script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.anyrydeArticle = 'true';
      script.textContent = JSON.stringify({
        '@context': 'https://schema.org', '@type': 'Article', headline: article.headline,
        description: article.description, datePublished: article.datePublished,
        dateModified: article.datePublished, mainEntityOfPage: canonical,
        author: {'@type':'Organization',name:'AnyRyde'},
        publisher: {'@type':'Organization',name:'AnyRyde',logo:{'@type':'ImageObject',url:`${ORIGIN}/images/anyryde.png`}},
      }).replace(/</g, '\\u003c');
      document.head.appendChild(script);
    }
  }, [pathname]);

  return null;
}
