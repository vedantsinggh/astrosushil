import { useEffect } from 'react';
import './App.css';
import AppRouter from './router/AppRouter';
import { useCurrencyStore } from './store/useCurrencyStore';
import OrganizationSchema from './components/schema/OrganizationSchema';
import { useAuthStore } from './store/useAuthStore';
import ErrorBoundary from './components/ErrorBoundary';

function App() {
  const fetchRates = useCurrencyStore((s) => s.fetchRates);
  const bootstrapSession = useAuthStore((s) => s.bootstrapSession);

  useEffect(() => {
    void bootstrapSession();
  }, [bootstrapSession]);

  useEffect(() => {
    // Delay well past LCP before fetching exchange rates (non-critical data).
    // requestIdleCallback with a short timeout fires as soon as React hydrates,
    // which puts it on the critical-path chain. A 8 s outer setTimeout ensures
    // the request only starts after the page is fully interactive.
    const timerId = setTimeout(() => {
      if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(fetchRates);
      } else {
        fetchRates();
      }
    }, 8000);
    return () => clearTimeout(timerId);
  }, []);

  return (
    <ErrorBoundary>
      <main>
        <OrganizationSchema />
        <AppRouter />
      </main>
    </ErrorBoundary>
  );
}

export default App;
