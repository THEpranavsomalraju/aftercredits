"use client";

import { Component, type ReactNode } from "react";

/**
 * Leaves its children out when drawing them fails, so one part of a page cannot replace the whole page with
 * "This page didn’t load". For parts a page is complete without. The failure is still reported.
 */
export class LeftOutOnError extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
