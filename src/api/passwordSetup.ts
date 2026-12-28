export const PASSWORD_SETUP_PATH = '/auth/set-password';

export function readPasswordSetupLink(url: URL) {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const type = fragment.get('type') || url.searchParams.get('type');
  const problem = fragment.get('error_code') || url.searchParams.get('error_code')
    || fragment.get('error') || url.searchParams.get('error');
  const legacyError = url.pathname === '/login' && Boolean(problem);
  if (url.pathname !== PASSWORD_SETUP_PATH && type !== 'invite' && type !== 'recovery' && !legacyError) return null;

  const accessToken = fragment.get('access_token');
  const refreshToken = fragment.get('refresh_token');
  const tokenHash = url.searchParams.get('token_hash');
  const code = url.searchParams.get('code');
  if (!problem && accessToken && refreshToken) return { kind: 'session' as const, accessToken, refreshToken };
  if (!problem && tokenHash && (type === 'invite' || type === 'recovery')) return { kind: 'otp' as const, tokenHash, type };
  if (!problem && code) return { kind: 'code' as const, code };
  return { kind: 'invalid' as const };
}
