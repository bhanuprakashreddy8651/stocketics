import { Component, type ReactNode } from 'react';

/** For extras such as the birthday popup: if one cannot open, the rest of the CRM keeps working. */
export class Optional extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}
