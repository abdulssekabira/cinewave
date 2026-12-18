'use client';

export function PrintButton() {
  return (
    <button type="button" className="btn btn-accent btn-small" onClick={() => window.print()}>
      Download / Print (PDF)
    </button>
  );
}
