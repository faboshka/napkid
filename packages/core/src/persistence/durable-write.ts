import { type FileSystem, joinPath, removeIfPresent } from "./file-system"

/** Where single files are staged before they replace their target (spec 10.3). */
export const STAGING_DIRECTORY = ".napkid/recovery/staging"

export interface DurableWriteOptions {
  /** A directory on the same volume as the target. Defaults to the workspace staging directory. */
  readonly stagingDirectory?: string
  /** A name no other write uses at the same time. */
  readonly token: string
}

/**
 * Replaces a file so that a crash leaves either the old content or the new, never a mixture: the content
 * is written and flushed beside the target, then renamed over it (spec 10.3). A staged file that a crash
 * leaves behind is removed when the workspace is next opened.
 */
export async function writeFileDurable(
  fs: FileSystem,
  path: string,
  data: Uint8Array,
  options: DurableWriteOptions,
): Promise<void> {
  const directory = options.stagingDirectory ?? STAGING_DIRECTORY
  const staged = joinPath(directory, `${options.token}.tmp`)
  await fs.makeDir(directory)
  await fs.createExclusive(staged, data)
  try {
    await fs.rename(staged, path)
  } catch (error) {
    await removeIfPresent(fs, staged).catch(() => undefined)
    throw error
  }
}
