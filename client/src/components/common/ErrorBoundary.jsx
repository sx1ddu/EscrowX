import { Component } from 'react';

/**
 * Catches rendering errors so one broken component shows a recovery message
 * instead of unmounting the whole app (a blank white page).
 * `resetKey` (e.g. the current URL path) clears the error on navigation.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info?.componentStack);
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="min-h-[50vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center">
          <h2 className="text-base font-bold text-slate-900">Something went wrong on this page</h2>
          <p className="text-xs text-slate-500 mt-2">
            Your funds and orders are not affected. Reload the page or go back to continue.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold"
            >
              Reload page
            </button>
            <a href="/" className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700">
              Go to home
            </a>
          </div>
        </div>
      </div>
    );
  }
}
