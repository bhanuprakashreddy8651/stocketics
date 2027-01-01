import { Component, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

/** Shows a way out when a screen cannot be drawn, instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error('Screen failed', error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="empty" role="alert"><strong>This screen could not be opened</strong><span>The CRM may have been updated, or the connection dropped. Reload to continue. Everything you saved is kept.</span><button className="btn" onClick={() => window.location.reload()}><RefreshCw size={15} /> Reload</button></div>;
  }
}
