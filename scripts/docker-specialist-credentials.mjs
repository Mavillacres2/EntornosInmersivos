import { passwordHash } from '/app/dist/middleware/SpecialistAuth.js';

try {
  let raw = '';
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (raw.length > 16384) throw new Error('Entrada demasiado grande.');
  }
  const { password } = JSON.parse(raw);
  raw = '';
  if (typeof password !== 'string' || password.length < 12 || password.length > 256)
    throw new Error('La contraseña debe tener entre 12 y 256 caracteres.');
  if (process.argv[2] === 'hash') {
    process.stdout.write(JSON.stringify({ passwordHash: await passwordHash(password) }));
  } else if (process.argv[2] === 'verify') {
    const response = await fetch('http://backend:3001/api/auth/login', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: process.env.SPECIALIST_USERNAME || "especialista", password })
    });
    if (!response.ok) throw new Error('No se pudo verificar el acceso: HTTP ' + response.status);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    if (!cookie) throw new Error('El servidor no creó la sesión del especialista.');
    const session = await fetch('http://backend:3001/api/auth/session', { headers: { cookie } });
    if (!session.ok || !(await session.json()).authorized)
      throw new Error('El servidor no reconoció la sesión.');
    const lock = await fetch('http://backend:3001/api/auth/lock', {
      method: 'POST', headers: { cookie }
    });
    if (!lock.ok) throw new Error('No se pudo cerrar la sesión de comprobación.');
    process.stdout.write(JSON.stringify({ verified: true }));
  } else throw new Error('Modo inválido.');
} catch (error) {
  // Never print input, hashes, session cookies or password values.
  console.error(error instanceof Error ? error.message : 'No se pudo configurar el acceso.');
  process.exitCode = 1;
}
