export default function LocationList({ locations, onChange }) {
  if (!locations.length) return null;

  function markCurrent(index, checked) {
    onChange(locations.map((location, i) => ({
      ...location,
      is_current: checked && i === index,
    })));
  }

  return (
    <ul className="space-y-2 mb-3">
      {locations.map((location, index) => (
        <li key={location.id ?? index} className="flex items-start gap-2 p-2 bg-blue-50/50 border border-blue-100 rounded-lg">
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-gray-900 break-words">{location.label}</div>
            <div className="text-xs text-gray-600 mt-0.5 break-words">{location.connection}</div>
            <label className="flex items-center gap-2 min-h-10 text-sm font-medium text-blue-800 cursor-pointer">
              <input
                type="checkbox"
                aria-label={`Current location: ${location.label} (${location.connection})`}
                checked={!!location.is_current}
                onChange={event => markCurrent(index, event.target.checked)}
                className="size-4 accent-blue-600"
              />
              Current location
            </label>
          </div>
          <button
            type="button"
            aria-label={`Remove ${location.label}`}
            onClick={() => onChange(locations.filter((_, i) => i !== index))}
            className="shrink-0 size-9 rounded-full text-gray-500 hover:text-red-600 hover:bg-red-50"
          >✕</button>
        </li>
      ))}
    </ul>
  );
}
