export default function ScanLoading() {
  return (
    <div className="system-state" aria-busy="true" aria-live="polite">
      <section>
        <span>Guidebook</span>
        <h1>Loading guidebook…</h1>
        <p>Fetching verified screenshots, steps, and safety records.</p>
        <div className="system-progress"><i /></div>
      </section>
    </div>
  );
}
