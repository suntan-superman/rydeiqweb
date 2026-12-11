import React from 'react';
import {Link, useParams} from 'react-router-dom';
import articles from './seo-articles.json';
import './articles.css';

export function ArticlesIndex() {
  return <div className="articles-page"><div className="articles-inner">
    <p className="articles-eyebrow">AnyRyde guides · Bakersfield pre-launch</p>
    <h1>Understand the ride marketplace</h1>
    <p>Explore how bidding and driver pricing are designed to work, and how drivers can think about trip costs before making an offer.</p>
    <div className="article-cards">{articles.map(item=><article key={item.slug}>
      <h2><Link to={item.path}>{item.headline}</Link></h2><p>{item.description}</p>
      <Link to={item.path}>Read the guide →</Link>
    </article>)}</div>
  </div></div>;
}

export function ArticlePage() {
  const {slug}=useParams(), item=articles.find(article=>article.slug===slug);
  if (!item) return <div className="articles-page"><div className="articles-inner"><h1>Guide unavailable</h1><Link to="/articles/">Browse guides</Link></div></div>;
  return <div className="articles-page"><div className="articles-inner">
    <nav aria-label="Guide breadcrumb"><Link to="/articles/">Guides</Link><span aria-hidden="true"> / </span>{item.headline}</nav>
    <article className="article-body" dangerouslySetInnerHTML={{__html:item.html}} />
    <aside className="article-next"><h2>Learn about AnyRyde</h2>
      <p>AnyRyde is preparing its Bakersfield launch. Explore the planned marketplace and current pre-launch information.</p>
      <Link className="btn" to="/about">Explore launch plans →</Link>
    </aside>
  </div></div>;
}
