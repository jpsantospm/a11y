// The signals the gate stops its stack on, and the exit code a shell reports for a process ended by one. Built-ins only.
import { constants } from 'node:os';

export const HANDLED_SIGNALS = Object.freeze(['SIGHUP', 'SIGINT', 'SIGTERM']);

export const signalExitCode = (sig) => 128 + constants.signals[sig];
