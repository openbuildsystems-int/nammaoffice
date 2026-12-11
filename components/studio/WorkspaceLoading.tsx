export function WorkspaceLoading() {
  return <div className="studio studio-route-loading" role="status" aria-live="polite" aria-busy="true">
    <div className="studio-brand">nammaoffice.<small>Admin workspace</small></div>
    <div className="studio-loading-content"><span className="studio-spinner" aria-hidden="true"/><p>Opening workspace…</p><div className="studio-skeleton"/><div className="studio-skeleton"/><div className="studio-skeleton"/></div>
  </div>;
}
