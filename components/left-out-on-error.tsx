"use client";

import { Component, type ReactNode } from "react";

/**
 * Leaves its children out when drawing them fails, so one part of a page cannot replace the whole page with
 * "This page didn’t load". For parts a page is complete without. The failure is still reported, and `onError`
 * is called, for whatever was waiting on the part that is now left out.
 */
export class LeftOutOnError extends Component<{ children: ReactNode; onError?: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
