/** Shown while files are dragged over the page. Only a picture of where to let go: it takes no clicks, and appears without any movement. */
export function ImportDropTarget() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 bg-backdrop p-3">
      <div className="grid h-full place-items-center rounded-dialog border-2 border-dashed border-soft bg-bg/80 p-6 text-center">
        <p className="text-2xl leading-tight font-semibold">Drop your file anywhere</p>
      </div>
    </div>
  );
}
