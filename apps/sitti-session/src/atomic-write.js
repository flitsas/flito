import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Write atómico (temp + fsync + rename) con permisos 0600 en POSIX.
 * Evita que el API lea un JSON a medias en el PVC compartido.
 */
export async function atomicWriteJson(targetPath, value) {
  const dir = path.dirname(targetPath);
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = path.join(dir, `.${path.basename(targetPath)}.${process.pid}.${Date.now()}.tmp`);
  const json = JSON.stringify(value, null, 2);
  try {
    const fd = await fsp.open(tmp, 'w', 0o600);
    try {
      await fd.writeFile(json, 'utf8');
      await fd.sync();
    } finally {
      await fd.close();
    }
    await fsp.rename(tmp, targetPath);
    if (os.platform() !== 'win32') {
      await fsp.chmod(targetPath, 0o600);
    }
  } catch (e) {
    try { await fsp.unlink(tmp); } catch { /* ignore */ }
    throw e;
  }
}

/** Comprueba que el path de escritura esté bajo un prefijo permitido (anti path-traversal). */
export function assertWritablePath(candidate, allowedPrefixes) {
  const resolved = path.resolve(candidate);
  const ok = allowedPrefixes.some((p) => {
    const base = path.resolve(p);
    return resolved === base || resolved.startsWith(base + path.sep);
  });
  if (!ok) {
    const err = new Error('storageStatePath fuera del volumen permitido');
    err.code = 'PATH_DENIED';
    throw err;
  }
  // No crear el archivo aquí; solo validar que el directorio exista o sea creable.
  if (!fs.existsSync(path.dirname(resolved))) {
    const err = new Error('Directorio del storage_state no existe');
    err.code = 'PATH_MISSING';
    throw err;
  }
  return resolved;
}
