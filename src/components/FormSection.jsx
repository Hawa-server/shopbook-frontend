// A small heading and white card for each part of a form (design.md cards: 16px padding, rounded corners).
export default function FormSection({ title, children }) {
  return (
    <section className="flex flex-col gap-4 rounded-summary bg-paper p-4">
      {title && <h2 className="text-secondary font-bold uppercase tracking-[0.08em] text-muted">{title}</h2>}
      {children}
    </section>
  );
}
