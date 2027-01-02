export default function LocationFilter({ active, onChange, empty }) {
  return (
    <div className="mt-2">
      <button
        type="button"
        aria-pressed={active}
        onClick={() => onChange(!active)}
        className="inline-flex items-center gap-2 px-4 min-h-11 rounded-full bg-white/95 backdrop-blur-md shadow-md text-sm font-medium text-slate-700 aria-pressed:bg-blue-600 aria-pressed:text-white"
      >
        <span className="flex items-center size-5 rounded-full border border-current justify-center" aria-hidden="true">
          {active && <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2"><path d="m3 8 3 3 7-7" /></svg>}
        </span>
        Current locations only
      </button>
      {active && empty && (
        <p role="status" className="mt-2 rounded-xl bg-white/95 shadow-md p-3 text-sm text-slate-700">
          No current locations yet. Search for someone and edit their profile to mark one.
        </p>
      )}
    </div>
  );
}
