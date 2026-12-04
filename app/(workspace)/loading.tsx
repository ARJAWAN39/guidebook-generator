export default function WorkspaceLoading() {
  return (
    <div className="system-state" aria-busy="true" aria-live="polite">
      <section>
        <span>Guidebook</span>
        <h1>Loading workspace…</h1>
        <p>Preparing your pages and evidence.</p>
        <div className="system-progress"><i /></div>
      </section>
    </div>
  );
}
