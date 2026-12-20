import { mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface JobWorkspace {
  dir: string;
  filePath: (name: string) => string;
}

export async function withJobWorkspace<T>(
  jobId: string,
  fn: (workspace: JobWorkspace) => Promise<T>,
): Promise<T> {
  const dir = join(tmpdir(), jobId);
  await mkdir(dir, { recursive: true });

  const workspace: JobWorkspace = {
    dir,
    filePath: (name: string) => join(dir, name),
  };

  try {
    return await fn(workspace);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
