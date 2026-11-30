import jwt from 'jsonwebtoken';

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) {
    throw new Error('JWT_SECRET must be set in server/.env and contain at least 32 characters');
  }
  return value;
}

export const sign = (user) =>
  jwt.sign({ id: String(user._id), name: user.name }, secret(), { expiresIn: '2h', issuer: 'collab-space' });

export const verify = (token) => jwt.verify(token, secret(), { issuer: 'collab-space' });

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return res.status(401).json({ error: 'Please log in to continue' });
  try {
    req.user = verify(match[1]);
    next();
  } catch {
    res.status(401).json({ error: 'Your session has expired. Please log in again.' });
  }
}
