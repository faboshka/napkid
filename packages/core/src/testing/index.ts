// Adapters for tests of the core and of code built on it (spec 10.1). Not used by the app itself.
export {
  type CrashVariant,
  createFaultFileSystem,
  type FailureRule,
  type FaultFileSystem,
  type FaultPlan,
  type OperationEvent,
  SimulatedCrash,
} from "../persistence/fault-file-system"
export { createMemoryFileSystem, type MemoryFileSystem } from "../persistence/memory-file-system"
