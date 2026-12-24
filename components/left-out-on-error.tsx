"use client";

import { Component, type ReactNode } from "react";

type LeftOutProps = {
  children: ReactNode;
  onError?: () => void;
  /** What stands in the part's place once it has failed. Without it nothing does. */
  instead?: ReactNode;
};

/**
 * Leaves its children out when drawing them fails, so one part of a page cannot replace the whole page with
 * "This page didn’t load". For parts a page is complete without. The failure is still reported, and `onError`
 * is called, for whatever was waiting on the part that is now left out.
 *
 * To try the part again, give this a new `key`: it then starts afresh.
 */
export class LeftOutOnError extends Component<LeftOutProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? (this.props.instead ?? null) : this.props.children;
  }
}
