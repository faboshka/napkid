import type { GhOutput, GhRunner, GhRunOptions } from "../github/gh.ts"

export function output(stdout = "", exitCode = 0, stderr = ""): GhOutput {
  return { exitCode, stdout, stderr }
}

export interface RecordingRunner {
  readonly runner: GhRunner
  /** The arguments of every start, in order. */
  readonly calls: string[][]
  readonly options: GhRunOptions[]
}

/** A runner that starts nothing: it notes what it was asked to start and answers from the function. */
export function recordingRunner(answer: (args: readonly string[]) => GhOutput | Promise<GhOutput>): RecordingRunner {
  const calls: string[][] = []
  const options: GhRunOptions[] = []
  return {
    calls,
    options,
    runner: async (args, runOptions) => {
      calls.push([...args])
      options.push(runOptions)
      return answer(args)
    },
  }
}
