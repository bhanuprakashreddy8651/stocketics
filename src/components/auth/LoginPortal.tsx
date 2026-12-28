import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound } from 'lucide-react';
import { useApp } from '../../state/store';
import stocketicsLogo from '../../assets/logo.jpg';

export const LoginPortal: React.FC = () => {
  const { login, resetPassword, updatePassword, passwordRecovery, passwordSetupError, showToast, isSupabaseReady } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (passwordRecovery) {
        if (password.length < 12) throw new Error('Use at least 12 characters for your new password.');
        if (password !== confirmPassword) throw new Error('The passwords do not match.');
        await updatePassword(password);
        setPassword(''); setConfirmPassword('');
      } else {
        await login(email, password);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign in failed. Check your account and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    if (!email.trim()) {
      setError('Enter your work email first to request a password reset.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await resetPassword(email);
      showToast('If this email has a CRM account, check your inbox for the password reset link.', 'info');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to request a password reset.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-portal-root">
      <div className="login-card">
        <div className="login-logo-box">
          <img src={stocketicsLogo} alt="Stocketics - Where Stock Meets Intelligence" className="login-logo-img" />
        </div>
        <h1 style={{ color: '#161e47', fontSize: '1.25rem', textAlign: 'center', margin: '0 0 var(--login-heading-gap)' }}>{passwordRecovery ? 'Choose a new password' : 'Sign in to Stocketics'}</h1>
        {(error || passwordSetupError) && <div className="login-error-banner" role="alert"><AlertCircle size={16} /><span>{error || passwordSetupError}</span></div>}
        {!isSupabaseReady && <div className="login-error-banner" role="status"><AlertCircle size={16} /><span>Authentication is not configured. Contact your administrator.</span></div>}
        <form onSubmit={handleSubmit} className="login-form">
          {!passwordRecovery && <div className="login-field-group">
            <div className="login-input-wrap">
              <input type="email" className="login-input" placeholder="Work email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required />
            </div>
          </div>}
          <div className="login-field-group">
            <div className="login-input-wrap">
              <input type={showPassword ? 'text' : 'password'} className="login-input" placeholder={passwordRecovery ? 'New password (12+ characters)' : 'Password'} autoComplete={passwordRecovery ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} required />
              <button type="button" className="login-eye-toggle" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          {passwordRecovery && <div className="login-field-group"><div className="login-input-wrap">
            <input type="password" className="login-input" placeholder="Confirm new password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} required />
          </div></div>}
          <button type="submit" className="login-submit-btn" disabled={loading || !isSupabaseReady}>
            {loading ? <span><span className="login-spinner" /> Please wait…</span> : passwordRecovery ? 'Update password' : 'Sign in'}
          </button>
          {!passwordRecovery && <button type="button" className="login-btn-link" onClick={handleReset} disabled={loading || !isSupabaseReady} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, width: '100%', marginTop: 'var(--login-reset-gap)' }}>
            <KeyRound size={14} /> Forgot password?
          </button>}
        </form>
        <p style={{ color: '#64748b', fontSize: '0.76rem', textAlign: 'center', lineHeight: 1.5, marginTop: 'var(--login-help-gap)' }}>
          Access is invitation only. Ask your administrator if you need an account.
        </p>
      </div>
      <div className="login-footer-info"><span>© 2026 Stocketics • Where Stock Meets Intelligence</span></div>
    </div>
  );
};
