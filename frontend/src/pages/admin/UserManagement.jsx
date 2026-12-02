export default function UserManagement() {
  return (
    <div>
      <h1 style={{ fontSize: '24px', fontWeight: '700', marginBottom: '8px' }}>User Management</h1>
      <p style={{ color: 'var(--color-text-muted)', fontSize: '14px', marginBottom: '24px' }}>
        Manage administrator, teacher, and student accounts.
      </p>
      <div
        style={{
          padding: '48px',
          textAlign: 'center',
          background: 'rgba(255,255,255,0.02)',
          border: '1px dashed var(--color-border)',
          borderRadius: '14px',
          color: 'var(--color-text-muted)',
          fontSize: '14px',
        }}
      >
        📋 Full user management UI will be built in Phase 13 (Dashboards).<br />
        <span style={{ fontSize: '12px', marginTop: '8px', display: 'block' }}>
          Users can be created via the seed script or the <code>/api/auth/register</code> endpoint (admin only).
        </span>
      </div>
    </div>
  );
}
