import React from 'react';
import { BrowserRouter, Routes, Route, useParams } from 'react-router-dom';
import Home from './pages/Home';
import EventView from './pages/EventView';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 pb-24">
          <h1 className="font-display text-3xl font-extrabold tracking-tight">Something broke on this page</h1>
          <p className="mt-2 text-muted">Reload to try again. Your saved days are safe.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 min-h-11 self-start rounded-full bg-ink px-5 font-semibold text-paper hover:opacity-90"
          >
            Reload
          </button>
          {import.meta.env.DEV && (
            <pre className="mt-6 overflow-auto whitespace-pre-wrap rounded-xl bg-surface-2 p-3 text-xs">
              {this.state.error?.toString()}
              {'\n'}
              {this.state.error?.stack}
            </pre>
          )}
        </main>
      );
    }
    return this.props.children;
  }
}

/** Remount per event so no state carries over between calendars. */
function EventRoute() {
  const { publicId } = useParams<{ publicId: string }>();
  return <EventView key={publicId} publicId={publicId ?? ''} />;
}

function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter basename="/wenfree">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/e/:publicId" element={<EventRoute />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
