export const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const token = auth ? localStorage.getItem('token') : null;
  const res = await fetch(`${API}/api${path}`, {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token && path !== '/auth/login' && path !== '/auth/register') {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.dispatchEvent(new Event('collab:session-expired'));
  }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
