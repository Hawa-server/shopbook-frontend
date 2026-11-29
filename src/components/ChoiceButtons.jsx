// A row of big choice buttons (design.md: 48px; the chosen one green with white text, aria-pressed so screen
// readers say which is chosen). Used for a product's type and unit, a size, and a reason. `error` shows a
// message under the buttons in words (never colour alone).
import Icon from './Icon.jsx';

export default function ChoiceButtons({ label, options, value, onChange, labelOf, error }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[0.9375rem] font-semibold">{label}</span>
      <div role="group" aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-2">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={`min-h-tap rounded-input border-[1.5px] px-3 py-2 font-bold ${value === option ? 'border-primary bg-primary text-paper' : `${error ? 'border-danger' : 'border-input-line'} bg-paper text-ink`}`}
          >
            {labelOf(option)}
          </button>
        ))}
      </div>
      {error && (
        <p className="flex items-start gap-1.5 text-secondary font-semibold text-danger">
          <Icon name="warning" size={18} className="mt-px" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
