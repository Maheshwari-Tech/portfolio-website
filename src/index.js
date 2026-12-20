import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';

// One build serves both sites. zen.shalinithebaria.com (or /zen, or ?zen on any host,
// handy for local testing) shows the ZEN journal page; everything else is the portfolio.
const { hostname, pathname, search } = window.location;
const isZen =
  hostname.startsWith('zen.') ||
  pathname === '/zen' ||
  pathname.startsWith('/zen/') ||
  new URLSearchParams(search).has('zen');

const Page = lazy(() => (isZen ? import('./zen/ZenPage') : import('./App')));

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  </React.StrictMode>
);
