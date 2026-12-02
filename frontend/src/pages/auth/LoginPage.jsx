import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import toast from 'react-hot-toast';
import useAuthStore from '../../store/authStore';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const ROLE_COLORS = {
  admin: { from: '#ef4444', to: '#f97316', label: 'Administrator' },
  teacher: { from: '#3b82f6', to: '#8b5cf6', label: 'Teacher' },
  student: { from: '#10b981', to: '#06b6d4', label: 'Student' },
};

const DEMO_CREDENTIALS = [
  { role: 'admin',   email: 'admin@intelliassess.com',    password: 'Admin@123456' },
  { role: 'teacher', email: 'teacher1@intelliassess.com', password: 'Teacher@123456' },
  { role: 'student', email: 'student1@intelliassess.com', password: 'Student@123456' },
];

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isLoading, error, clearError, user, token } = useAuthStore();
  const [showPassword, setShowPassword] = useState(false);
  const [particles, setParticles] = useState([]);

  const from = location.state?.from?.pathname || null;

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm({ resolver: zodResolver(loginSchema) });

  // Redirect if already authenticated
  useEffect(() => {
    if (token && user) {
      const dashboards = {
        admin: '/admin/dashboard',
        teacher: '/teacher/dashboard',
        student: '/student/dashboard',
      };
      navigate(from || dashboards[user.role], { replace: true });
    }
  }, [token, user, navigate, from]);

  // Generate floating particles
  useEffect(() => {
    const items = Array.from({ length: 18 }, (_, i) => ({
      id: i,
      x: Math.random() * 100,
      y: Math.random() * 100,
      size: Math.random() * 4 + 2,
      duration: Math.random() * 12 + 8,
      delay: Math.random() * 6,
      opacity: Math.random() * 0.3 + 0.05,
    }));
    setParticles(items);
  }, []);

  const onSubmit = async (data) => {
    clearError();
    const result = await login(data.email, data.password);
    if (result.success) {
      toast.success('Welcome back!');
      const dashboards = {
        admin: '/admin/dashboard',
        teacher: '/teacher/dashboard',
        student: '/student/dashboard',
      };
      navigate(from || dashboards[result.role], { replace: true });
    } else {
      toast.error(result.error || 'Login failed');
    }
  };

  const fillDemo = (cred) => {
    setValue('email', cred.email);
    setValue('password', cred.password);
  };

  return (
    <div style={styles.page}>
      {/* Animated background */}
      <div style={styles.bg}>
        <div style={styles.bgGradient1} />
        <div style={styles.bgGradient2} />
        <div style={styles.bgGrid} />
      </div>

      {/* Floating particles */}
      {particles.map((p) => (
        <div
          key={p.id}
          style={{
            position: 'fixed',
            left: `${p.x}%`,
            top: `${p.y}%`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            borderRadius: '50%',
            background: 'rgba(99, 130, 246, 0.6)',
            opacity: p.opacity,
            animation: `pulse-glow ${p.duration}s ease-in-out ${p.delay}s infinite alternate`,
            pointerEvents: 'none',
          }}
        />
      ))}

      {/* Login card */}
      <div style={styles.card} className="glass animate-fade-in">
        {/* Logo / Header */}
        <div style={styles.header}>
          <div style={styles.logoWrap}>
            <div style={styles.logoIcon}>
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                <path d="M12 2L2 7L12 12L22 7L12 2Z" stroke="#60a5fa" strokeWidth="2" strokeLinejoin="round" />
                <path d="M2 17L12 22L22 17" stroke="#a78bfa" strokeWidth="2" strokeLinejoin="round" />
                <path d="M2 12L12 17L22 12" stroke="#60a5fa" strokeWidth="2" strokeLinejoin="round" strokeOpacity="0.5" />
              </svg>
            </div>
          </div>
          <h1 style={styles.title} className="gradient-text">IntelliAssess</h1>
          <p style={styles.subtitle}>AI-Driven Adaptive Assessment Platform</p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit(onSubmit)} style={styles.form} noValidate>
          {/* Email */}
          <div style={styles.field}>
            <label style={styles.label} htmlFor="email">Email Address</label>
            <div style={styles.inputWrap}>
              <span style={styles.inputIcon}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/>
                  <polyline points="22,6 12,13 2,6"/>
                </svg>
              </span>
              <input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@school.edu"
                style={{
                  ...styles.input,
                  ...(errors.email ? styles.inputError : {}),
                }}
                {...register('email')}
              />
            </div>
            {errors.email && (
              <span style={styles.errorMsg}>{errors.email.message}</span>
            )}
          </div>

          {/* Password */}
          <div style={styles.field}>
            <label style={styles.label} htmlFor="password">Password</label>
            <div style={styles.inputWrap}>
              <span style={styles.inputIcon}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                </svg>
              </span>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••"
                style={{
                  ...styles.input,
                  paddingRight: '44px',
                  ...(errors.password ? styles.inputError : {}),
                }}
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                style={styles.eyeBtn}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                    <line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                    <circle cx="12" cy="12" r="3"/>
                  </svg>
                )}
              </button>
            </div>
            {errors.password && (
              <span style={styles.errorMsg}>{errors.password.message}</span>
            )}
          </div>

          {/* Server error */}
          {error && (
            <div style={styles.serverError}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2">
                <circle cx="12" cy="12" r="10"/>
                <line x1="12" y1="8" x2="12" y2="12"/>
                <line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              {error}
            </div>
          )}

          {/* Submit */}
          <button
            id="btn-login"
            type="submit"
            disabled={isLoading}
            style={{
              ...styles.submitBtn,
              ...(isLoading ? styles.submitBtnDisabled : {}),
            }}
          >
            {isLoading ? (
              <>
                <div style={styles.spinner} />
                Signing in...
              </>
            ) : (
              'Sign In'
            )}
          </button>
        </form>

        {/* Demo credentials */}
        <div style={styles.demoSection}>
          <div style={styles.divider}>
            <span style={styles.dividerLine} />
            <span style={styles.dividerText}>Demo Accounts</span>
            <span style={styles.dividerLine} />
          </div>
          <div style={styles.demoBtns}>
            {DEMO_CREDENTIALS.map((cred) => {
              const rc = ROLE_COLORS[cred.role];
              return (
                <button
                  key={cred.role}
                  type="button"
                  id={`demo-${cred.role}`}
                  onClick={() => fillDemo(cred)}
                  style={{
                    ...styles.demoBtn,
                    background: `linear-gradient(135deg, ${rc.from}18, ${rc.to}18)`,
                    border: `1px solid ${rc.from}40`,
                  }}
                >
                  <div
                    style={{
                      ...styles.demoDot,
                      background: `linear-gradient(135deg, ${rc.from}, ${rc.to})`,
                    }}
                  />
                  {rc.label}
                </button>
              );
            })}
          </div>
          <p style={styles.demoHint}>
            Click a role to auto-fill credentials, then click Sign In
          </p>
        </div>
      </div>

      {/* Footer */}
      <p style={styles.footer}>
        IntelliAssess &copy; {new Date().getFullYear()} — AI-Driven Assessment Research Platform
      </p>
    </div>
  );
}

const styles = {
  page: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
    position: 'relative',
    overflow: 'hidden',
  },
  bg: {
    position: 'fixed',
    inset: 0,
    zIndex: 0,
  },
  bgGradient1: {
    position: 'absolute',
    top: '-20%',
    left: '-10%',
    width: '60%',
    height: '60%',
    background: 'radial-gradient(ellipse, rgba(37, 99, 235, 0.15) 0%, transparent 70%)',
    borderRadius: '50%',
  },
  bgGradient2: {
    position: 'absolute',
    bottom: '-20%',
    right: '-10%',
    width: '50%',
    height: '50%',
    background: 'radial-gradient(ellipse, rgba(124, 58, 237, 0.12) 0%, transparent 70%)',
    borderRadius: '50%',
  },
  bgGrid: {
    position: 'absolute',
    inset: 0,
    backgroundImage: `
      linear-gradient(rgba(255,255,255,0.015) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255,255,255,0.015) 1px, transparent 1px)
    `,
    backgroundSize: '50px 50px',
  },
  card: {
    position: 'relative',
    zIndex: 1,
    width: '100%',
    maxWidth: '440px',
    borderRadius: '20px',
    padding: '40px',
    boxShadow: '0 25px 60px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.06)',
  },
  header: {
    textAlign: 'center',
    marginBottom: '32px',
  },
  logoWrap: {
    display: 'flex',
    justifyContent: 'center',
    marginBottom: '12px',
  },
  logoIcon: {
    width: '56px',
    height: '56px',
    background: 'linear-gradient(135deg, rgba(37,99,235,0.2), rgba(124,58,237,0.2))',
    border: '1px solid rgba(99,130,246,0.3)',
    borderRadius: '16px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: '28px',
    fontWeight: '700',
    letterSpacing: '-0.5px',
    margin: '0 0 6px',
  },
  subtitle: {
    fontSize: '13px',
    color: 'var(--color-text-muted)',
    letterSpacing: '0.3px',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
  },
  field: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
  },
  label: {
    fontSize: '13px',
    fontWeight: '500',
    color: 'var(--color-text-muted)',
    letterSpacing: '0.3px',
  },
  inputWrap: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
  },
  inputIcon: {
    position: 'absolute',
    left: '13px',
    color: 'var(--color-text-faint)',
    display: 'flex',
    alignItems: 'center',
    pointerEvents: 'none',
  },
  input: {
    width: '100%',
    height: '44px',
    background: 'rgba(255,255,255,0.04)',
    border: '1px solid var(--color-border)',
    borderRadius: '10px',
    color: 'var(--color-text)',
    fontSize: '14px',
    paddingLeft: '40px',
    paddingRight: '12px',
    outline: 'none',
    transition: 'border-color 0.2s, background 0.2s',
  },
  inputError: {
    borderColor: '#ef4444',
    background: 'rgba(239,68,68,0.05)',
  },
  eyeBtn: {
    position: 'absolute',
    right: '12px',
    background: 'none',
    border: 'none',
    color: 'var(--color-text-faint)',
    display: 'flex',
    alignItems: 'center',
    padding: '4px',
    borderRadius: '4px',
    transition: 'color 0.2s',
  },
  errorMsg: {
    fontSize: '12px',
    color: '#ef4444',
    marginTop: '2px',
  },
  serverError: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '10px 14px',
    background: 'rgba(239,68,68,0.08)',
    border: '1px solid rgba(239,68,68,0.25)',
    borderRadius: '8px',
    fontSize: '13px',
    color: '#f87171',
  },
  submitBtn: {
    height: '46px',
    background: 'linear-gradient(135deg, #2563eb 0%, #7c3aed 100%)',
    border: 'none',
    borderRadius: '10px',
    color: 'white',
    fontSize: '15px',
    fontWeight: '600',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    transition: 'opacity 0.2s, transform 0.1s',
    boxShadow: '0 4px 20px rgba(37,99,235,0.35)',
    marginTop: '4px',
  },
  submitBtnDisabled: {
    opacity: 0.7,
    cursor: 'not-allowed',
  },
  spinner: {
    width: '16px',
    height: '16px',
    border: '2px solid rgba(255,255,255,0.3)',
    borderTop: '2px solid white',
    borderRadius: '50%',
    animation: 'spin 0.8s linear infinite',
  },
  demoSection: {
    marginTop: '28px',
  },
  divider: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    marginBottom: '14px',
  },
  dividerLine: {
    flex: 1,
    height: '1px',
    background: 'var(--color-border)',
  },
  dividerText: {
    fontSize: '11px',
    color: 'var(--color-text-faint)',
    textTransform: 'uppercase',
    letterSpacing: '1px',
    whiteSpace: 'nowrap',
  },
  demoBtns: {
    display: 'flex',
    gap: '8px',
  },
  demoBtn: {
    flex: 1,
    padding: '8px 10px',
    borderRadius: '8px',
    fontSize: '12px',
    fontWeight: '500',
    color: 'var(--color-text)',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '6px',
    transition: 'transform 0.15s, opacity 0.15s',
    letterSpacing: '0.2px',
  },
  demoDot: {
    width: '7px',
    height: '7px',
    borderRadius: '50%',
    flexShrink: 0,
  },
  demoHint: {
    textAlign: 'center',
    fontSize: '11px',
    color: 'var(--color-text-faint)',
    marginTop: '10px',
  },
  footer: {
    position: 'relative',
    zIndex: 1,
    marginTop: '24px',
    fontSize: '12px',
    color: 'var(--color-text-faint)',
    textAlign: 'center',
  },
};
